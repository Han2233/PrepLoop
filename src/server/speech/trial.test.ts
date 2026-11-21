import { expect, it, vi } from 'vitest';
import { parseEnv } from '../env';
import { speechTrial, trialQuestion, trialSegments } from './trial';

const env = parseEnv({
  DASHSCOPE_API_KEY: 'test-a',
  AZURE_SPEECH_KEY: 'test-b',
  AZURE_SPEECH_REGION: 'eastus',
});
const ali = {
  transcripts: [
    {
      sentences: [
        { begin_time: 0, end_time: 1500, speaker_id: 0, text: '你好' },
        { text: '无时间' },
      ],
    },
  ],
};
const azure = {
  recognizedPhrases: [
    {
      recognitionStatus: 'Success',
      offsetInTicks: 12500000,
      durationInTicks: 3250000,
      speaker: 1,
      nBest: [{ display: '你好' }],
    },
    { recognitionStatus: 'NoMatch' },
  ],
};
function mock(...responses: unknown[]) {
  return vi.fn<typeof fetch>(async () => {
    if (!responses.length) throw new Error('Unexpected call');
    const next = responses.shift();
    return next instanceof Response ? next : Response.json(next);
  });
}
it('preserves speaker zero and observed times, including Azure 100 ns ticks', () => {
  expect(trialSegments('aliyun', ali)).toEqual([
    { speaker: '0', startMs: 0, endMs: 1500, text: '你好' },
    { speaker: null, startMs: null, endMs: null, text: '无时间' },
  ]);
  expect(trialSegments('azure', azure)).toEqual([
    { speaker: '1', startMs: 1250, endMs: 1575, text: '你好' },
  ]);
});
it('submits and checks an existing Ali task; signed results receive no auth', async () => {
  const request = mock(
    { output: { task_id: 'saved' } },
    { output: { task_status: 'RUNNING' } },
    {
      output: {
        task_status: 'SUCCEEDED',
        results: [{ subtask_status: 'SUCCEEDED', transcription_url: 'https://files.example/r' }],
      },
    },
    ali,
  );
  const probe = speechTrial('aliyun', env, request);
  expect(await probe.submit('https://audio.example/file')).toBe('saved');
  expect(await probe.collect('saved')).toEqual({ state: 'pending' });
  expect(await probe.collect('saved')).toMatchObject({
    state: 'done',
    segments: [{ speaker: '0' }, { speaker: null }],
  });
  expect(JSON.parse(request.mock.calls[0]![1]!.body as string).parameters.diarization_enabled).toBe(
    true,
  );
  expect(request.mock.calls.at(-1)![1]!.headers).toBeUndefined();
});
it('follows Azure result listings and never sends the subscription key on file download', async () => {
  const request = mock(
    {
      self: 'https://eastus.api.cognitive.microsoft.com/speechtotext/transcriptions/abc?api-version=2025-10-15',
    },
    { status: 'Succeeded' },
    {
      values: [
        { kind: 'TranscriptionReport', links: { contentUrl: 'https://example.com/log' } },
        { kind: 'Transcription', links: { contentUrl: 'https://example.com/audio-result' } },
      ],
    },
    azure,
  );
  const probe = speechTrial('azure', env, request);
  expect(await probe.submit('https://example.com/mono.wav')).toBe('abc');
  expect(await probe.collect('abc')).toMatchObject({
    state: 'done',
    segments: [{ startMs: 1250 }],
  });
  expect(request.mock.calls.at(-1)![0]).toBe('https://example.com/audio-result');
  expect(request.mock.calls.at(-1)![1]!.headers).toBeUndefined();
});
it('surfaces task failures, missing credentials and invalid synthesis responses', async () => {
  expect(() => speechTrial('azure', parseEnv({}))).toThrow('AZURE_SPEECH_KEY');
  await expect(
    speechTrial(
      'aliyun',
      env,
      mock({ output: { task_status: 'SUCCEEDED', results: [{ subtask_status: 'FAILED' }] } }),
    ).collect('x'),
  ).rejects.toThrow('未成功');
  await expect(speechTrial('azure', env, mock(new Response('bad'))).speak()).rejects.toThrow('WAV');
  const audio = Buffer.alloc(100);
  audio.write('RIFF');
  audio.write('WAVE', 8);
  const request = mock(
    { output: { audio: { url: 'http://bucket.oss-cn-beijing.aliyuncs.com/out.wav' } } },
    new Response(audio),
  );
  expect((await speechTrial('aliyun', env, request).speak('xunanchuan_v3.1')).length).toBe(100);
  const [endpoint, options] = request.mock.calls[0]!;
  expect(endpoint).toBe(
    'https://dashscope.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer',
  );
  expect(JSON.parse(String(options?.body))).toEqual({
    model: 'qwen-audio-3.1-tts-plus',
    input: {
      text: trialQuestion,
      voice: 'xunanchuan_v3.1',
      rate: 1,
      format: 'wav',
      sample_rate: 24000,
    },
  });
  expect(String(request.mock.calls[1]![0])).toMatch(/^https:/);
  expect(request.mock.calls[1]![1]!.headers).toBeUndefined();
});
it('uploads one private trial WAV with the temporary policy before resolving its OSS key', async () => {
  const request = mock(
    {
      data: {
        upload_host: 'https://example.com/upload',
        upload_dir: 'trial/files',
        policy: 'p',
        signature: 's',
        oss_access_key_id: 'access',
        x_oss_object_acl: 'private',
        x_oss_forbid_overwrite: 'true',
        max_file_size_mb: '100',
      },
    },
    new Response(''),
    { output: { task_id: 'file-task' } },
  );
  expect(await speechTrial('aliyun', env, request).submit(new Blob(['fixture']))).toBe('file-task');
  expect(request.mock.calls[1]![1]!.headers).toBeUndefined();
  const data = request.mock.calls[1]![1]!.body as FormData;
  expect(data.get('x-oss-object-acl')).toBe('private');
  expect(request.mock.calls[2]![1]!.headers).toMatchObject({
    'X-DashScope-OssResourceResolve': 'enable',
  });
  expect(JSON.parse(request.mock.calls[2]![1]!.body as string).input.file_urls).toEqual([
    'oss://' + data.get('key'),
  ]);
});

it('replaces the streaming PCM length sentinels with the actual lengths of the downloaded WAV', async () => {
  const wav = Buffer.from(
    '52494646bfffff7f57415645666d74201000000001000100c05d000080bb000002001000646174619bffff7f01000200',
    'hex',
  );
  const request = mock(
    { output: { audio: { url: 'https://files.example/voice.wav' } } },
    new Response(wav),
  );
  const saved = await speechTrial('aliyun', env, request).speak();
  expect(saved.readUInt32LE(4)).toBe(saved.length - 8);
  expect(saved.readUInt32LE(40)).toBe(4);
  expect(saved.subarray(44)).toEqual(wav.subarray(44));
});

it('distinguishes known pre-submission failures and rejected requests from an uncertain submission', async () => {
  const { SpeechSubmissionRejected } = await import('./trial');
  const unauthorized = () => new Response(null, { status: 401 });
  await expect(
    speechTrial('aliyun', env, mock(unauthorized())).submit(new Blob(['wav'])),
  ).rejects.toBeInstanceOf(SpeechSubmissionRejected);
  await expect(
    speechTrial('aliyun', env, mock(unauthorized())).submit('https://files.example/in'),
  ).rejects.toBeInstanceOf(SpeechSubmissionRejected);
  await expect(
    speechTrial('aliyun', env, mock(new Response(null, { status: 503 }))).submit(
      'https://files.example/in',
    ),
  ).rejects.not.toBeInstanceOf(SpeechSubmissionRejected);
});

it('keeps empty provider sentences in trial metrics for comparability with previous runs', () => {
  expect(
    trialSegments('aliyun', {
      transcripts: [{ sentences: [{ text: '', speaker_id: 0, begin_time: 10, end_time: 20 }] }],
    }),
  ).toEqual([{ text: '', speaker: '0', startMs: 10, endMs: 20 }]);
});
