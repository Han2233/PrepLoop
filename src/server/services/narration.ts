import { createHash } from 'node:crypto';
import { previewText, type NarrationRequest, type VoiceOptions } from '../../lib/narration';
import { readInterview } from '../db/repositories/interviews';
import { readProject } from '../db/repositories/projects';
import { readNarrationSettings } from '../db/repositories/users';
import { AppError } from '../errors';
import { synthesizeNarration } from '../speech/tts';
import { readLesson } from './lessons';
import { splitSentences } from '../../lib/narration-sentences';
import type { ServiceContext } from './context';

// Media players may request overlapping ranges of the same rendition.
export function createNarrator(synthesize = synthesizeNarration, byteLimit = 32 * 1024 * 1024) {
  const audio = new Map<string, Buffer>();
  const pending = new Map<string, Promise<Buffer>>();
  let size = 0;

  async function render(scope: string, text: string, options: VoiceOptions) {
    const key = createHash('sha256')
      .update(JSON.stringify([scope, text, options.voice, options.speed]))
      .digest('hex');
    const ready = audio.get(key);
    if (ready) return ready;
    const existing = pending.get(key);
    if (existing) return existing;
    const task = synthesize(text, options)
      .then((wav) => {
        if (wav.length <= byteLimit) {
          for (const [oldKey, previous] of audio) {
            if (size + wav.length <= byteLimit) break;
            audio.delete(oldKey);
            size -= previous.length;
          }
          audio.set(key, wav);
          size += wav.length;
        }
        return wav;
      })
      .catch(() => {
        throw new AppError('provider_error');
      })
      .finally(() => pending.delete(key));
    pending.set(key, task);
    return task;
  }

  return async (ctx: ServiceContext, input: NarrationRequest) => {
    if (input.kind === 'preview') return render('preview', previewText, input);
    if (input.kind === 'lesson') {
      const course = await readLesson(ctx, input.projectId, input.lessonId);
      const step = course?.content.steps.find((s) => s.id === input.stepId);
      const text =
        input.sentence === undefined
          ? step?.narration
          : step && splitSentences(step.narration)[Number(input.sentence)];
      if (!text) throw new AppError('not_found');
      return render(ctx.ownerId, text, await readNarrationSettings(ctx));
    }
    const [project, row] = await Promise.all([
      readProject(ctx, input.projectId),
      readInterview(ctx, input.projectId, input.interviewId),
    ]);
    const turn = row?.state.turns.at(-1);
    if (!project || row?.status !== 'awaiting_answer' || !turn || turn.seq !== Number(input.seq))
      throw new AppError('not_found');
    const settings = await readNarrationSettings(ctx);
    return render(ctx.ownerId, turn.question, settings);
  };
}
export const narrate = createNarrator();
