import { z } from 'zod';
import { getEnv } from '../env';

export const trialProvider = z.enum(['aliyun', 'azure']);
export type TrialProvider = z.infer<typeof trialProvider>;
export const trialQuestion = '如果 Redis 缓存失效，大量请求同时打到 MySQL，你会如何保护数据库？';
export const taskId = z.string().regex(/^[a-zA-Z0-9-]{1,128}$/);
const httpsUrl = z.url({ protocol: /^https$/ });
const integer = z.int().nonnegative();
const speaker = z.union([integer, z.string().min(1)]).nullish();
const aliResult = z.object({
  transcripts: z.array(
    z.object({
      sentences: z.array(
        z.object({
          text: z.string(),
          begin_time: integer.nullish(),
          end_time: integer.nullish(),
          speaker_id: speaker,
        }),
      ),
    }),
  ),
});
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
  if (provider === 'aliyun')
    return aliResult.parse(raw).transcripts.flatMap((t) =>
      t.sentences.map((s) => {
        const timed = s.begin_time != null && s.end_time != null && s.end_time > s.begin_time;
        return {
          text: s.text,
          speaker: s.speaker_id == null ? null : String(s.speaker_id),
          startMs: timed ? s.begin_time! : null,
          endMs: timed ? s.end_time! : null,
        };
      }),
    );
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

// An explicit rejection or a failure before submission is safe to retry.
export class SpeechSubmissionRejected extends Error {}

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
    ? env.DASHSCOPE_WORKSPACE_ID
      ? 'https://' + env.DASHSCOPE_WORKSPACE_ID + '.cn-beijing.maas.aliyuncs.com/api/v1'
      : 'https://dashscope.aliyuncs.com/api/v1'
    : 'https://' +
      env.AZURE_SPEECH_REGION +
      '.api.cognitive.microsoft.com/speechtotext/transcriptions';
  const version = '?api-version=2025-10-15';
  const headers: Record<string, string> = ali
    ? { Authorization: 'Bearer ' + key }
    : { 'Ocp-Apim-Subscription-Key': key };
  async function send(url: string, options: RequestInit = {}, submitting = false) {
    const response = await request(url, {
      ...options,
      redirect: 'error',
      signal: AbortSignal.timeout(60000),
    });
    if (!response.ok) {
      const body = z
        .object({ code: z.string().regex(/^[A-Za-z0-9_.-]{1,80}$/) })
        .safeParse(await response.json().catch(() => null));
      const message =
        provider + ' HTTP ' + response.status + (body.success ? ' ' + body.data.code : '');
      if (submitting && [400, 401, 403, 404, 413, 415, 422, 429].includes(response.status))
        throw new SpeechSubmissionRejected(message);
      throw new Error(message);
    }
    return response;
  }
  function post(
    url: string,
    data: unknown,
    extra: Record<string, string> = {},
    submitting = false,
  ) {
    return send(
      url,
      {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json', ...extra },
        body: JSON.stringify(data),
      },
      submitting,
    );
  }
  function resultUrl(raw: string) {
    const url = new URL(raw);
    // Some DashScope result links use http on the official OSS host.
    if (ali && url.protocol === 'http:' && url.hostname.endsWith('.aliyuncs.com'))
      url.protocol = 'https:';
    return httpsUrl.parse(url.href);
  }
  async function uploadTrialWav(wav: Blob) {
    if (!ali) throw new Error('本地 WAV 临时上传适用于阿里云；Azure 批量识别使用签名 URL');
    const policy = z
      .object({
        data: z.object({
          upload_host: httpsUrl,
          upload_dir: z.string().min(1),
          policy: z.string(),
          signature: z.string(),
          oss_access_key_id: z.string(),
          x_oss_object_acl: z.literal('private'),
          x_oss_forbid_overwrite: z.string(),
          max_file_size_mb: z.coerce.number().positive(),
        }),
      })
      .parse(
        await (
          await send(base + '/uploads?action=getPolicy&model=paraformer-v2', { headers })
        ).json(),
      ).data;
    if (wav.size > policy.max_file_size_mb * 1024 * 1024) throw new Error('超过本次临时上传容量');
    const fileName = crypto.randomUUID() + '.wav',
      key = policy.upload_dir + '/' + fileName;
    const form = new FormData();
    for (const [field, value] of Object.entries({
      OSSAccessKeyId: policy.oss_access_key_id,
      Signature: policy.signature,
      policy: policy.policy,
      'x-oss-object-acl': policy.x_oss_object_acl,
      'x-oss-forbid-overwrite': policy.x_oss_forbid_overwrite,
      key,
      success_action_status: '200',
    }))
      form.set(field, value);
    form.set('file', wav, fileName);
    await send(policy.upload_host, { method: 'POST', body: form });
    return 'oss://' + key;
  }
  async function submit(source: string | Blob) {
    const temporary = typeof source !== 'string';
    let audioUrl: string;
    try {
      audioUrl = temporary ? await uploadTrialWav(source) : httpsUrl.parse(source);
    } catch (cause) {
      throw new SpeechSubmissionRejected(
        cause instanceof Error && !(cause instanceof z.ZodError)
          ? cause.message
          : '录音上传或地址校验未通过',
        { cause },
      );
    }
    if (ali) {
      const response = await post(
        base + '/services/audio/asr/transcription',
        {
          model: 'paraformer-v2',
          input: { file_urls: [audioUrl] },
          parameters: {
            channel_id: [0],
            diarization_enabled: true,
            speaker_count: 2,
            language_hints: ['zh', 'en'],
            timestamp_alignment_enabled: true,
          },
        },
        {
          'X-DashScope-Async': 'enable',
          ...(temporary ? { 'X-DashScope-OssResourceResolve': 'enable' } : {}),
        },
        true,
      );
      return z.object({ output: z.object({ task_id: taskId }) }).parse(await response.json()).output
        .task_id;
    }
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
    let link: string;
    if (ali) {
      const status = z
        .object({
          output: z.object({
            task_status: z.enum([
              'PENDING',
              'RUNNING',
              'SUCCEEDED',
              'FAILED',
              'CANCELED',
              'UNKNOWN',
            ]),
            results: z
              .array(
                z.object({ subtask_status: z.string(), transcription_url: z.string().optional() }),
              )
              .optional(),
          }),
        })
        .parse(await (await send(base + '/tasks/' + id, { headers })).json()).output;
      if (status.task_status === 'RUNNING' || status.task_status === 'PENDING')
        return { state: 'pending' };
      const item = status.results?.[0];
      if (
        status.task_status !== 'SUCCEEDED' ||
        item?.subtask_status !== 'SUCCEEDED' ||
        !item.transcription_url
      )
        throw new Error('阿里云任务或文件未成功');
      link = item.transcription_url;
    } else {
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
      link = file.links.contentUrl;
    }
    // Signed output downloads do not need the service key.
    return {
      state: 'done',
      segments: trialSegments(provider, await (await send(resultUrl(link))).json()),
    };
  }
  async function speak() {
    let response: Response;
    if (ali) {
      const r = await post(base + '/services/aigc/multimodal-generation/generation', {
        model: 'qwen3-tts-flash',
        input: { text: trialQuestion, voice: 'Cherry', language_type: 'Chinese' },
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
