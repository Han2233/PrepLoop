import { createHash } from 'node:crypto';
import { z } from 'zod';
import { getEnv } from '../env';
import { createBailianAsr } from './bailian-asr';
import { SpeechSubmissionRejected } from './transport';
import type { AsrAdapter, AsrTask } from './types';

const fakeId = z.string().regex(/^fake-(recording|answer)-[a-f0-9]{64}$/);

const fakeAsr: AsrAdapter = {
  async submit(source, mode = 'recording') {
    const hash = createHash('sha256');
    const reader = source.stream().getReader();
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read())
      hash.update(chunk.value);
    return 'fake-' + mode + '-' + hash.digest('hex');
  },
  async collect(id) {
    fakeId.parse(id);
    const text = '这是用于离线开发的模拟转写。';
    return {
      state: 'done',
      rawResult: { fake: true, text },
      utterances: [
        {
          seq: 1,
          speakerLabel: null,
          speakerRole: 'unknown',
          text,
          startMs: null,
          endMs: null,
          timingPrecision: 'none',
        },
      ],
    };
  },
};

// Upstream callers supply a mono WAV from owner-scoped storage.
async function validateWav(source: Blob, maxBytes: number) {
  if (source.size > maxBytes) throw new SpeechSubmissionRejected('录音超过上传上限');
  const header = Buffer.from(await source.slice(0, 12).arrayBuffer());
  if (header.toString('ascii', 0, 4) !== 'RIFF' || header.toString('ascii', 8, 12) !== 'WAVE')
    throw new SpeechSubmissionRejected('请提供单声道 WAV 录音');
  let mono = false;
  for (let offset = 12; offset + 8 <= source.size;) {
    const chunk = Buffer.from(await source.slice(offset, offset + 12).arrayBuffer());
    const size = chunk.readUInt32LE(4);
    const name = chunk.toString('ascii', 0, 4);
    if (name === 'fmt ' && size >= 16 && offset + 8 + size <= source.size) {
      if (chunk.readUInt16LE(10) !== 1)
        throw new SpeechSubmissionRejected('请先将录音转换为单声道');
      mono = true;
    }
    if (name === 'data' && mono && size > 0 && offset + 8 + size <= source.size) return;
    offset += 8 + size + (size % 2);
  }
  throw new SpeechSubmissionRejected('WAV 音频缺少完整的声音数据');
}

export function getAsrAdapter(env = getEnv(), request: typeof fetch = fetch): AsrAdapter {
  const adapter = env.SPEECH_PROVIDER === 'aliyun' ? createBailianAsr(env, request) : fakeAsr;
  return {
    async submit(source, mode = 'recording') {
      await validateWav(source, env.MEDIA_MAX_UPLOAD_BYTES);
      return adapter.submit(source, mode);
    },
    collect: adapter.collect,
  };
}

type ShortAnswerInput =
  | { wav: Blob; onSubmitted: (providerTaskId: string) => Promise<void> }
  | { providerTaskId: string };

// The file API is asynchronous. Persist its ID before the first poll, including for short answers.
export async function transcribeShortAnswer(adapter: AsrAdapter, input: ShortAnswerInput) {
  let providerTaskId: string;
  if ('providerTaskId' in input) {
    providerTaskId = input.providerTaskId;
  } else {
    providerTaskId = await adapter.submit(input.wav, 'answer');
    await input.onSubmitted(providerTaskId);
  }
  let result: AsrTask = { state: 'pending' };
  for (let attempt = 0; attempt < 10; attempt++) {
    if (attempt > 0) await new Promise<void>((resolve) => setTimeout(resolve, 2000));
    result = await adapter.collect(providerTaskId);
    if (result.state !== 'pending') break;
  }
  return { providerTaskId, ...result };
}
