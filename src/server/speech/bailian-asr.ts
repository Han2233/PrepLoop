import { z } from 'zod';
import type { Env } from '../env';
import { bailianBase, httpsUrl, speechHttp, SpeechSubmissionRejected, taskId } from './transport';
import type { AsrTask, AsrUtterance } from './types';

const asrModel = 'qwen-audio-3.1-asr-flash-filetrans';
const time = z.int().nonnegative().nullish();
export const bailianSentence = z.object({
  text: z.string(),
  begin_time: time,
  end_time: time,
  speaker_id: z.union([z.int().nonnegative(), z.string().min(1)]).nullish(),
});
const channel = z
  .object({ text: z.string().optional(), sentences: z.array(bailianSentence).optional() })
  .refine((t) => t.sentences !== undefined || t.text !== undefined);

export function sentenceUtterance(s: z.infer<typeof bailianSentence>, seq: number): AsrUtterance {
  const { begin_time: startMs, end_time: endMs, speaker_id } = s;
  const timed = startMs != null && endMs != null && endMs > startMs;
  return {
    seq,
    text: s.text,
    speakerRole: 'unknown',
    speakerLabel: speaker_id == null ? null : String(speaker_id),
    timingPrecision: timed ? 'segment' : 'none',
    startMs: timed ? startMs : null,
    endMs: timed ? endMs : null,
  };
}

export function bailianUtterances(raw: unknown): AsrUtterance[] {
  const result = z
    .object({
      transcripts: z.array(channel),
      properties: z.object({ original_duration_in_milliseconds: time }).nullish(),
    })
    .parse(raw);
  const duration = result.properties?.original_duration_in_milliseconds;
  const utterances: AsrUtterance[] = [];
  for (const t of result.transcripts) {
    const sentences = t.sentences?.filter((s) => s.text.trim()) ?? [];
    for (const s of sentences) {
      utterances.push(sentenceUtterance(s, utterances.length + 1));
    }
    // A channel-level transcript can locate the whole file, never an individual sentence.
    if (!sentences.length && t.text?.trim()) {
      const timed = duration != null && duration > 0;
      utterances.push({
        seq: utterances.length + 1,
        text: t.text,
        speakerLabel: null,
        speakerRole: 'unknown',
        timingPrecision: timed ? 'chunk' : 'none',
        startMs: timed ? 0 : null,
        endMs: timed ? duration : null,
      });
    }
  }
  return utterances;
}

export function createBailianAsr(env: Env, request: typeof fetch = fetch) {
  if (!env.DASHSCOPE_API_KEY) throw new Error('需要北京区 DASHSCOPE_API_KEY');
  const base = bailianBase(env);
  const { send, post, headers, resultUrl } = speechHttp('aliyun', env.DASHSCOPE_API_KEY, request);
  async function uploadWav(wav: Blob) {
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
          await send(base + '/uploads?action=getPolicy&model=' + asrModel, { headers })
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

  async function submit(
    source: string | Blob,
    mode: 'recording' | 'answer' = 'recording',
    speakerCount?: 2,
  ) {
    const temporary = typeof source !== 'string';
    let audioUrl: string;
    try {
      audioUrl = temporary ? await uploadWav(source) : httpsUrl.parse(source);
    } catch (cause) {
      throw new SpeechSubmissionRejected(
        cause instanceof Error && !(cause instanceof z.ZodError)
          ? cause.message
          : '录音上传或地址校验未通过',
        { cause },
      );
    }
    const response = await post(
      base + '/services/audio/asr/transcription',
      {
        model: asrModel,
        input: { file_urls: [audioUrl] },
        parameters: {
          channel_id: [0],
          diarization_enabled: mode !== 'answer',
          ...(speakerCount ? { speaker_count: speakerCount } : {}),
          language_hints: ['zh', 'en'],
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
  async function collect(id: string): Promise<AsrTask> {
    taskId.parse(id);
    const status = z
      .object({
        output: z.object({
          task_id: taskId.optional(),
          task_status: z.enum(['PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELED', 'UNKNOWN']),
          results: z
            .array(
              z.object({ subtask_status: z.string(), transcription_url: z.string().optional() }),
            )
            .optional(),
        }),
      })
      .parse(await (await send(base + '/tasks/' + id, { headers })).json()).output;
    if (status.task_id && status.task_id !== id) throw new Error('转写结果的任务 ID 不匹配');
    if (status.task_status === 'RUNNING' || status.task_status === 'PENDING')
      return { state: 'pending' };
    const item = status.results?.[0];
    if (
      status.task_status !== 'SUCCEEDED' ||
      item?.subtask_status !== 'SUCCEEDED' ||
      !item.transcription_url
    )
      return {
        state: 'failed',
        reason: status.task_status === 'SUCCEEDED' ? 'FILE_FAILED' : status.task_status,
      };

    const rawResult = z
      .record(z.string(), z.unknown())
      .parse(await (await send(resultUrl(item.transcription_url))).json());
    return { state: 'done', rawResult, utterances: bailianUtterances(rawResult) };
  }
  return { submit, collect };
}
