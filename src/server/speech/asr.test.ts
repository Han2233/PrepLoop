import { expect, it, vi } from 'vitest';
import { parseEnv } from '../env';
import { bailianUtterances } from './bailian-asr';
import { getAsrAdapter, transcribeShortAnswer } from './asr';
import type { AsrAdapter } from './types';

const real = parseEnv({
  SPEECH_PROVIDER: 'aliyun',
  DASHSCOPE_API_KEY: 'test-only',
  DASHSCOPE_WORKSPACE_ID: 'test-workspace',
});
const waveBytes = Buffer.from(
  '524946462800000057415645666d74201000000001000100803e0000007d000002001000646174610400000001000200',
  'hex',
);
const wav = new Blob([waveBytes]);
const noNetwork = vi.fn<typeof fetch>(() => {
  throw new Error('Unexpected network access');
});

it('selects the configured adapter and validates the input before requesting a private upload', async () => {
  expect(() => parseEnv({ SPEECH_PROVIDER: 'aliyun' })).toThrow('DASHSCOPE_API_KEY');
  const stereo = Buffer.from(waveBytes);
  stereo.writeUInt16LE(2, 22);
  const asr = getAsrAdapter(real, noNetwork);
  await expect(asr.submit(new Blob([stereo]))).rejects.toThrow('单声道');
  await expect(asr.submit(new Blob([waveBytes.subarray(0, -1)]))).rejects.toThrow('完整');
  await expect(
    getAsrAdapter({ ...real, MEDIA_MAX_UPLOAD_BYTES: 12 }, noNetwork).submit(wav),
  ).rejects.toThrow('上限');
  expect(noNetwork).not.toHaveBeenCalled();
});

it('can retrieve an offline task from a new adapter instance', async () => {
  const env = parseEnv({});
  const id = await getAsrAdapter(env, noNetwork).submit(wav);
  expect(await getAsrAdapter(env, noNetwork).submit(wav)).toBe(id);
  const offline = await getAsrAdapter(env, noNetwork).collect(id);
  expect(offline).toMatchObject({
    state: 'done',
    rawResult: { fake: true },
    utterances: [{ timingPrecision: 'none', speakerRole: 'unknown', startMs: null, endMs: null }],
  });
  await expect(getAsrAdapter(env, noNetwork).collect('bogus')).rejects.toThrow();
});

it.each([
  ['recording', true],
  ['answer', false],
] as const)(
  'submits %s to the configured Beijing workspace with the intended diarization mode',
  async (mode, diarization) => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          data: {
            upload_host: 'https://bucket.example',
            upload_dir: 'trial',
            policy: 'p',
            signature: 's',
            oss_access_key_id: 'a',
            x_oss_object_acl: 'private',
            x_oss_forbid_overwrite: 'true',
            max_file_size_mb: 1,
          },
        }),
      )
      .mockResolvedValueOnce(new Response(''))
      .mockResolvedValueOnce(Response.json({ output: { task_id: 'recorded-id' } }));
    expect(await getAsrAdapter(real, request).submit(wav, mode)).toBe('recorded-id');
    expect(request.mock.calls[0]![0]).toBe(
      'https://test-workspace.cn-beijing.maas.aliyuncs.com/api/v1/uploads?action=getPolicy&model=qwen-audio-3.1-asr-flash-filetrans',
    );
    const [, options] = request.mock.calls[2]!;
    const body = JSON.parse(String(options?.body));
    expect(body.model).toBe('qwen-audio-3.1-asr-flash-filetrans');
    expect(body.parameters).toEqual({
      channel_id: [0],
      language_hints: ['zh', 'en'],
      diarization_enabled: diarization,
    });
    expect(body.parameters).not.toHaveProperty('speaker_count');
    expect((request.mock.calls[1]![1]?.body as FormData).get('file')).toHaveProperty(
      'size',
      wav.size,
    );
    expect(request.mock.calls[1]![1]?.headers).toBeUndefined();
  },
);

it('keeps the provider payload and source text while leaving identities unconfirmed', async () => {
  const raw = {
    properties: { original_duration_in_milliseconds: 500 },
    transcripts: [
      {
        sentences: [
          {
            speaker_id: 0,
            begin_time: 0,
            end_time: 125,
            text: '  原话。',
            words: [{ text: '原话' }],
          },
          { speaker_id: 'S2', begin_time: 200, end_time: 120, text: '顺序异常' },
          { begin_time: 250, text: '缺少终点' },
        ],
      },
    ],
  };
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({
        output: {
          task_id: 'abc',
          task_status: 'SUCCEEDED',
          results: [
            { subtask_status: 'SUCCEEDED', transcription_url: 'https://files.example/result' },
          ],
        },
      }),
    )
    .mockResolvedValueOnce(Response.json(raw));
  const done = await getAsrAdapter(real, request).collect('abc');
  expect(done).toMatchObject({
    state: 'done',
    rawResult: raw,
    utterances: [
      {
        seq: 1,
        speakerLabel: '0',
        speakerRole: 'unknown',
        timingPrecision: 'segment',
        startMs: 0,
        endMs: 125,
        text: '  原话。',
      },
      {
        seq: 2,
        speakerLabel: 'S2',
        speakerRole: 'unknown',
        timingPrecision: 'none',
        startMs: null,
        endMs: null,
      },
      { seq: 3, speakerLabel: null, timingPrecision: 'none', startMs: null, endMs: null },
    ],
  });
  expect(request.mock.calls[1]![1]?.headers).toBeUndefined();
});

it('uses file duration only for the whole-channel fallback, and preserves silence', () => {
  const channel = { text: '完整的块', content_duration_in_milliseconds: 200 };
  expect(bailianUtterances({ transcripts: [channel] })).toMatchObject([
    { timingPrecision: 'none', startMs: null, endMs: null },
  ]);
  expect(
    bailianUtterances({
      properties: { original_duration_in_milliseconds: 350 },
      transcripts: [channel],
    }),
  ).toMatchObject([{ timingPrecision: 'chunk', startMs: 0, endMs: 350, text: '完整的块' }]);
  expect(bailianUtterances({ transcripts: [{ sentences: [], text: '  ' }] })).toEqual([]);
  expect(() => bailianUtterances({ transcripts: [{}] })).toThrow();
});

it.each(['FAILED', 'CANCELED', 'UNKNOWN'])('reports terminal task status %s', async (status) => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json({ output: { task_status: status } }));
  expect(await getAsrAdapter(real, request).collect('abc')).toEqual({
    state: 'failed',
    reason: status,
  });
  expect(request).toHaveBeenCalledTimes(1);
});

it('rejects a mismatched task ID without downloading, and leaves temporary failures resumable', async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ output: { task_id: 'other', task_status: 'PENDING' } }))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ output: { task_status: 'RUNNING' } }));
  const asr = getAsrAdapter(real, request);
  await expect(asr.collect('abc')).rejects.toThrow('ID');
  await expect(asr.collect('abc')).rejects.toThrow('503');
  expect(await asr.collect('abc')).toEqual({ state: 'pending' });
  expect(request.mock.calls.map(([url]) => String(url))).toEqual(
    Array(3).fill('https://test-workspace.cn-beijing.maas.aliyuncs.com/api/v1/tasks/abc'),
  );
});

it('checkpoints a short answer before polling; a later call resumes after the wait limit', async () => {
  vi.useFakeTimers();
  try {
    const events: string[] = [];
    const asr: AsrAdapter = {
      submit: vi.fn(async () => {
        events.push('submit');
        return 'abc';
      }),
      collect: vi.fn(async () => {
        events.push('poll');
        return { state: 'pending' as const };
      }),
    };
    const waiting = transcribeShortAnswer(asr, {
      wav,
      onSubmitted: async (id) => {
        events.push(id);
      },
    });
    await vi.runAllTimersAsync();
    expect(await waiting).toEqual({ providerTaskId: 'abc', state: 'pending' });
    expect(events.slice(0, 3)).toEqual(['submit', 'abc', 'poll']);
    expect(asr.collect).toHaveBeenCalledTimes(10);
    vi.mocked(asr.collect).mockResolvedValueOnce({ state: 'done', rawResult: {}, utterances: [] });
    expect(await transcribeShortAnswer(asr, { providerTaskId: 'abc' })).toMatchObject({
      providerTaskId: 'abc',
      state: 'done',
    });
    expect(asr.submit).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it('does not poll when the caller fails to save a newly issued ID', async () => {
  const asr: AsrAdapter = { submit: vi.fn(async () => 'abc'), collect: vi.fn() };
  const received: string[] = [];
  await expect(
    transcribeShortAnswer(asr, {
      wav,
      onSubmitted: async (id) => {
        received.push(id);
        throw new Error('checkpoint unavailable');
      },
    }),
  ).rejects.toThrow('checkpoint unavailable');
  expect(received).toEqual(['abc']);
  expect(asr.collect).not.toHaveBeenCalled();
  expect(asr.submit).toHaveBeenCalledTimes(1);
});
