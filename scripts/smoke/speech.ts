import { loadEnvConfig } from '@next/env';
import { mkdir, open, readFile, writeFile, unlink } from 'node:fs/promises';
import { openAsBlob } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import {
  SpeechSubmissionRejected,
  speechTrial,
  bailianTrialVoice,
  taskId,
  trialProvider,
  trialSegments,
  trialQuestion,
} from '../../src/server/speech/trial';
import { getAsrAdapter, transcribeShortAnswer } from '../../src/server/speech/asr';
import { getEnv } from '../../src/server/env';
import { compareTrial } from './speech-comparison';

const usage = `pnpm smoke:speech asr-submit <样本名> <单声道WAV>
pnpm smoke:speech asr-collect <样本名> [已有任务ID]
pnpm smoke:speech asr-short <样本名> [首次提交的单声道WAV]
pnpm smoke:speech submit-file aliyun <样本名> <本地WAV>
pnpm smoke:speech submit <aliyun|azure> <样本名> <临时录音URL文件>
pnpm smoke:speech collect <aliyun|azure> <样本名> [已有任务ID]
pnpm smoke:speech tts aliyun <试听名> [音色ID]
pnpm smoke:speech tts azure <试听名>
pnpm smoke:speech inspect <aliyun|azure> <原始结果JSON> <新样本名>
pnpm smoke:speech compare <人工参考JSON> <转写片段JSON>`;
const localName = z
  .string()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/)
  .refine((s) => !/^(con|prn|aux|nul|lpt[1-9]|com[1-9])$/i.test(s));
async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf8'));
}
// An empty task file after interruption requires recovery with the known provider task ID.
async function withNewTask<T>(
  path: string,
  run: (record: (id: string) => Promise<void>) => Promise<T>,
) {
  const handle = await open(path, 'wx', 0o600);
  let recorded = false;
  let rejected = false;
  try {
    return await run(async (id) => {
      console.info('任务 ID', id);
      await handle.writeFile(JSON.stringify({ taskId: id }) + '\n');
      await handle.sync();
      recorded = true;
    });
  } catch (error) {
    rejected = !recorded && error instanceof SpeechSubmissionRejected;
    throw error;
  } finally {
    await handle.close();
    if (rejected) await unlink(path);
  }
}
const savedId = async (path: string) => z.object({ taskId }).parse(await readJson(path)).taskId;

async function asrSmoke(cmd: string, args: string[]) {
  loadEnvConfig(process.cwd());
  const env = getEnv();
  const asr = getAsrAdapter(env);
  const [sample, input] = args;
  if (args.length > 2) throw new Error(usage);
  const dir = join('.data', 'asr-smoke', localName.parse(sample), env.SPEECH_PROVIDER);
  await mkdir(dir, { recursive: true });
  const checkpoint = join(dir, 'task.json');
  if (cmd === 'asr-submit' && input) {
    const wav = await openAsBlob(input, { type: 'audio/wav' });
    return withNewTask(checkpoint, async (record) => record(await asr.submit(wav)));
  }
  async function collect() {
    if (cmd === 'asr-collect') {
      const id = input === undefined ? await savedId(checkpoint) : taskId.parse(input);
      return { providerTaskId: id, ...(await asr.collect(id)) };
    }
    if (cmd !== 'asr-short') throw new Error(usage);
    if (!input) return transcribeShortAnswer(asr, { providerTaskId: await savedId(checkpoint) });
    const wav = await openAsBlob(input, { type: 'audio/wav' });
    return withNewTask(checkpoint, (onSubmitted) =>
      transcribeShortAnswer(asr, { wav, onSubmitted }),
    );
  }
  const task = await collect();
  if (task.state === 'failed') throw new Error('转写任务失败：' + task.reason);
  if (task.state === 'pending') {
    console.info('处理中，可按同一任务 ID 续查。', task.providerTaskId);
    return;
  }
  const output = join(dir, taskId.parse(task.providerTaskId) + '-utterances.json');
  await writeFile(output, JSON.stringify(task.utterances, null, 2) + '\n', { mode: 0o600 });
  console.info(task.utterances.length + ' 段发言', output);
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  if (!cmd || cmd === '--help') {
    console.info(usage);
    return;
  }
  if (cmd === 'compare' && args.length === 2) {
    console.info(
      JSON.stringify(compareTrial(await readJson(args[0]!), await readJson(args[1]!)), null, 2),
    );
    return;
  }
  if (['asr-submit', 'asr-collect', 'asr-short'].includes(cmd)) return asrSmoke(cmd, args);
  const provider = trialProvider.parse(args[0]);
  const name = localName.parse(cmd === 'inspect' ? args[2] : args[1]);
  const dir = join('.data', 'speech-trials', name, provider);
  await mkdir(dir, { recursive: true });
  const job = join(dir, 'task.json'),
    result = join(dir, 'segments.json');
  const save = (path: string, value: unknown) =>
    writeFile(path, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  if (cmd === 'inspect' && args.length === 3) {
    await save(result, trialSegments(provider, await readJson(args[1]!)));
    console.info(result);
    return;
  }
  loadEnvConfig(process.cwd());
  const trial = speechTrial(provider);
  if ((cmd === 'submit' || cmd === 'submit-file') && args.length === 3) {
    if (cmd === 'submit-file' && provider !== 'aliyun') throw new Error(usage);
    const source =
      cmd === 'submit-file'
        ? await openAsBlob(args[2]!, { type: 'audio/wav' })
        : z.url({ protocol: /^https$/ }).parse((await readFile(args[2]!, 'utf8')).trim());
    if (typeof source !== 'string') {
      const signature = Buffer.from(await source.slice(0, 12).arrayBuffer());
      if (
        signature.toString('ascii', 0, 4) !== 'RIFF' ||
        signature.toString('ascii', 8, 12) !== 'WAVE'
      )
        throw new Error('请提供 WAV 录音');
    }
    await withNewTask(job, async (record) => record(await trial.submit(source)));
  } else if (cmd === 'collect' && (args.length === 2 || args.length === 3)) {
    const id = args[2] ?? (await savedId(job));
    const report = await trial.collect(id);
    if (report.state === 'pending') {
      console.info('任务处理中，可再次 collect 同一任务。');
      return;
    }
    await save(result, report.segments);
    console.info(result);
  } else if (cmd === 'tts' && (args.length === 2 || (provider === 'aliyun' && args.length === 3))) {
    const voice = bailianTrialVoice.optional().parse(args[2]);
    const audio = join(dir, 'question.wav');
    const file = await open(audio, 'wx', 0o600);
    try {
      const bytes = await trial.speak(voice);
      await file.writeFile(bytes);
    } catch (error) {
      await file.close();
      await unlink(audio);
      throw error;
    }
    await file.close();
    console.info(trialQuestion + '\n' + audio);
  } else throw new Error(usage);
}
main().catch((e: unknown) => {
  console.error(
    e instanceof z.ZodError
      ? '数据格式不符合语音试跑约定，请检查输入和服务返回字段。'
      : e instanceof Error
        ? e.message
        : '语音试跑失败',
  );
  process.exitCode = 1;
});
