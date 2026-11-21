import { mkdir, open, readFile, writeFile, unlink } from 'node:fs/promises';
import { openAsBlob } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import {
  SpeechSubmissionRejected,
  speechTrial,
  taskId,
  trialProvider,
  trialSegments,
  trialQuestion,
} from '../../src/server/speech/trial';
import { compareTrial } from './speech-comparison';

const usage = `pnpm smoke:speech submit-file aliyun <样本名> <本地WAV>
pnpm smoke:speech submit <aliyun|azure> <样本名> <临时录音URL文件>
pnpm smoke:speech collect <aliyun|azure> <样本名> [已有任务ID]
pnpm smoke:speech tts <aliyun|azure> <试听名>
pnpm smoke:speech inspect <aliyun|azure> <原始结果JSON> <新样本名>
pnpm smoke:speech compare <人工参考JSON> <转写片段JSON>`;
const localName = z
  .string()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/)
  .refine((s) => !/^(con|prn|aux|nul|lpt[1-9]|com[1-9])$/i.test(s));
async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf8'));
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
    // Reserve the submission before making a billable call; collect can recover an existing ID.
    const handle = await open(job, 'wx', 0o600);
    let rejected = false;
    try {
      const id = await trial.submit(source);
      console.info('任务 ID', id);
      await handle.writeFile(JSON.stringify({ taskId: id }) + '\n');
    } catch (error) {
      rejected = error instanceof SpeechSubmissionRejected;
      throw error;
    } finally {
      await handle.close();
      if (rejected) await unlink(job);
    }
  } else if (cmd === 'collect' && (args.length === 2 || args.length === 3)) {
    const id = args[2] ?? z.object({ taskId }).parse(await readJson(job)).taskId;
    const report = await trial.collect(id);
    if (report.state === 'pending') {
      console.info('任务处理中，可再次 collect 同一任务。');
      return;
    }
    await save(result, report.segments);
    console.info(result);
  } else if (cmd === 'tts' && args.length === 2) {
    const audio = join(dir, 'question.wav');
    const file = await open(audio, 'wx', 0o600);
    try {
      const bytes = await trial.speak();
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
