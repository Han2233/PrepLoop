import { z } from 'zod';
import { getEnv } from '../env';
import { bailianSentence, sentenceUtterance, createBailianAsr } from './bailian-asr';
import type { AsrUtterance } from './types';
import { bailianBase, httpsUrl, speechHttp, SpeechSubmissionRejected, taskId } from './transport';
export { SpeechSubmissionRejected, taskId } from './transport';

export const trialProvider = z.enum(['aliyun', 'azure']);
export type TrialProvider = z.infer<typeof trialProvider>;
export const bailianTrialVoice = z.enum([
  'longanlingxin_v3.1',
  'xunanchuan_v3.1',
  'longanhuan_v3.1',
  'longanfengyue_v3.1',
]);
export const trialQuestion = '如果 Redis 缓存失效，大量请求同时打到 MySQL，你会如何保护数据库？';
const integer = z.int().nonnegative();
const speaker = z.union([integer, z.string().min(1)]).nullish();
const azureResult = z.object({
  recognizedPhrases: z.array(
    z.object({
      recognitionStatus: z.string(),
      offsetInTicks: integer.nullish(),
      durationInTicks: integer.nullish(),
      speaker,
      nBest: z.array(z.object({ display: z.string() })).optional(),
    }),
  ),
});
export const trialSegment = z
  .object({
    text: z.string(),
    speaker: z.string().nullable(),
    startMs: integer.nullable(),
    endMs: integer.nullable(),
  })
  .refine(
    (s) => (s.startMs === null ? s.endMs === null : s.endMs !== null && s.endMs > s.startMs),
    'Invalid time range',
  );
export type Segment = z.infer<typeof trialSegment>;

export function trialSegments(provider: TrialProvider, raw: unknown): Segment[] {
  if (provider === 'aliyun') {
    const result = z
      .object({ transcripts: z.array(z.object({ sentences: z.array(bailianSentence) })) })
      .parse(raw);
    return result.transcripts.flatMap((t) =>
      t.sentences.map((s, i) => toTrialSegment(sentenceUtterance(s, i + 1))),
    );
  }
  return azureResult
    .parse(raw)
    .recognizedPhrases.filter((p) => p.recognitionStatus === 'Success')
    .map((p) => {
      const start = p.offsetInTicks,
        duration = p.durationInTicks;
      const timed =
        start != null &&
        duration != null &&
        Math.round((start + duration) / 10000) > Math.round(start / 10000);
      return {
        text: z.string().min(1).parse(p.nBest?.[0]?.display),
        speaker: p.speaker == null ? null : String(p.speaker),
        startMs: timed ? Math.round(start / 10000) : null,
        endMs: timed ? Math.round((start + duration) / 10000) : null,
      };
    });
}

export function finalizeTrialWav(bytes: Buffer) {
  if (
    bytes.length <= 44 ||
    bytes.toString('ascii', 0, 4) !== 'RIFF' ||
    bytes.toString('ascii', 8, 12) !== 'WAVE'
  )
    throw new Error('合成结果缺少 WAV 音频');
  // Qwen returns this fixed-length PCM header even for a finished non-streaming download.
  if (
    bytes.readUInt32LE(4) === 0x7fffffbf &&
    bytes.toString('ascii', 12, 16) === 'fmt ' &&
    bytes.readUInt32LE(16) === 16 &&
    bytes.readUInt16LE(20) === 1 &&
    bytes.toString('ascii', 36, 40) === 'data' &&
    bytes.readUInt32LE(40) === 0x7fffff9b
  ) {
    const blockAlign = bytes.readUInt16LE(32);
    if (!blockAlign || (bytes.length - 44) % blockAlign) throw new Error('合成 WAV 音频帧不完整');
    bytes.writeUInt32LE(bytes.length - 8, 4);
    bytes.writeUInt32LE(bytes.length - 44, 40);
  }
  return bytes;
}

function toTrialSegment(u: AsrUtterance): Segment {
  return { text: u.text, speaker: u.speakerLabel, startMs: u.startMs, endMs: u.endMs };
}

// Trial-only integrations; the product still uses its existing speech setting.
export function speechTrial(
  provider: TrialProvider,
  env = getEnv(),
  request: typeof fetch = fetch,
) {
  const ali = provider === 'aliyun';
  const key = ali ? env.DASHSCOPE_API_KEY : env.AZURE_SPEECH_KEY;
  if (!key || (!ali && !env.AZURE_SPEECH_REGION))
    throw new Error(
      ali ? '需要北京区 DASHSCOPE_API_KEY' : '需要 AZURE_SPEECH_KEY 和 AZURE_SPEECH_REGION',
    );
  const base = ali
    ? bailianBase(env)
    : 'https://' +
      env.AZURE_SPEECH_REGION +
      '.api.cognitive.microsoft.com/speechtotext/transcriptions';
  const version = '?api-version=2025-10-15';
  const { send, post, headers, resultUrl } = speechHttp(provider, key, request);
  const asr = ali ? createBailianAsr(env, request) : null;
  async function submit(source: string | Blob) {
    if (asr) return asr.submit(source, 'recording', 2);
    if (typeof source !== 'string')
      throw new SpeechSubmissionRejected('Azure 批量识别使用签名 URL');
    const url = httpsUrl.safeParse(source);
    if (!url.success) throw new SpeechSubmissionRejected('录音地址校验未通过');
    const audioUrl = url.data;
    const response = await post(
      base + ':submit' + version,
      {
        displayName: 'PrepLoop speech trial',
        locale: 'zh-CN',
        contentUrls: [audioUrl],
        properties: {
          channels: [0],
          diarization: { enabled: true, maxSpeakers: 2 },
          timeToLiveHours: 48,
        },
      },
      {},
      true,
    );
    const self = z.object({ self: httpsUrl }).parse(await response.json()).self;
    return taskId.parse(new URL(self).pathname.split('/').at(-1));
  }
  async function collect(
    id: string,
  ): Promise<{ state: 'pending' } | { state: 'done'; segments: Segment[] }> {
    taskId.parse(id);
    if (asr) {
      const task = await asr.collect(id);
      if (task.state === 'failed') throw new Error('阿里云任务或文件未成功');
      return task.state === 'pending'
        ? task
        : { state: 'done', segments: trialSegments('aliyun', task.rawResult) };
    }
    const url = base + '/' + id;
    const status = z
      .object({ status: z.enum(['NotStarted', 'Running', 'Succeeded', 'Failed']) })
      .parse(await (await send(url + version, { headers })).json()).status;
    if (status === 'NotStarted' || status === 'Running') return { state: 'pending' };
    if (status === 'Failed') throw new Error('Azure 转写任务失败');
    const listing = z
      .object({
        values: z.array(
          z.object({ kind: z.string(), links: z.object({ contentUrl: z.string() }) }),
        ),
      })
      .parse(await (await send(url + '/files' + version, { headers })).json());
    const file = listing.values.find((f) => f.kind === 'Transcription');
    if (!file) throw new Error('Azure 任务没有转写结果文件');
    const link = file.links.contentUrl;
    // Signed output downloads do not need the service key.
    return {
      state: 'done',
      segments: trialSegments(provider, await (await send(resultUrl(link))).json()),
    };
  }
  async function speak(voice: z.infer<typeof bailianTrialVoice> = 'longanlingxin_v3.1') {
    let response: Response;
    if (ali) {
      const r = await post(base + '/services/audio/tts/SpeechSynthesizer', {
        model: 'qwen-audio-3.1-tts-plus',
        input: { text: trialQuestion, voice, format: 'wav', sample_rate: 24000 },
      });
      const audio = z
        .object({ output: z.object({ audio: z.object({ url: z.string() }) }) })
        .parse(await r.json()).output.audio;
      response = await send(resultUrl(audio.url));
    } else {
      response = await send(
        'https://' + env.AZURE_SPEECH_REGION + '.tts.speech.microsoft.com/cognitiveservices/v1',
        {
          method: 'POST',
          headers: {
            ...headers,
            'Content-Type': 'application/ssml+xml',
            'X-Microsoft-OutputFormat': 'riff-24khz-16bit-mono-pcm',
            'User-Agent': 'PrepLoop-Speech-Trial',
          },
          body:
            '<speak version="1.0" xml:lang="zh-CN"><voice name="zh-CN-XiaoxiaoNeural">' +
            trialQuestion +
            '</voice></speak>',
        },
      );
    }
    return finalizeTrialWav(Buffer.from(await response.arrayBuffer()));
  }
  return { submit, collect, speak };
}
