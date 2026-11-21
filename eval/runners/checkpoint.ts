import type { UUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import type { generateStructured } from '../../src/server/ai';
import type { StructuredInput } from '../../src/server/ai/model';
import { saveJson } from './records';

const count = z.int().nonnegative().nullable();
const response = z.object({
  output: z.json(),
  usage: z.object({
    cacheHitInputTokens: count,
    cacheMissInputTokens: count,
    outputTokens: count,
    reasoningTokens: count,
  }),
  costUsd: z.number().nullable(),
  latencyMs: z.number(),
  requestedModel: z.string(),
  responseModel: z.string().nullable(),
  systemFingerprint: z.string().nullable(),
  promptRef: z.string(),
  invocationId: z.uuid().transform((id) => id as UUID),
  attempt: z.int().positive(),
});
const checkpoint = z.object({
  key: z.string(),
  pending: z.string().nullable(),
  stages: z.record(z.string(), response),
});

export function checkpointed(
  path: string,
  key: string,
  generate: typeof generateStructured,
): typeof generateStructured {
  const saved = existsSync(path)
    ? checkpoint.parse(JSON.parse(readFileSync(path, 'utf8')))
    : undefined;
  const state =
    saved?.key === key ? saved : ({ key, pending: null, stages: {} } as z.infer<typeof checkpoint>);
  return async <S extends z.ZodType>(input: StructuredInput<S>) => {
    const previous = state.stages[input.purpose];
    if (previous) return { ...previous, output: input.schema.parse(previous.output) };
    if (state.pending) throw new Error('interrupted_call_unknown: ' + state.pending);
    state.pending = input.purpose;
    saveJson(path, state);
    const result = await generate(input);
    state.stages[input.purpose] = response.parse(result);
    state.pending = null;
    saveJson(path, state);
    return result;
  };
}
