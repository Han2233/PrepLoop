import type { z } from 'zod';
import { readDeepSeekKey } from '../db/repositories/deepseek-keys';
import { getEnv } from '../env';
import { AppError } from '../errors';
import type { CallContext } from './call-record';
import { DeepSeekTransport } from './deepseek';
import { FakeLLM } from './fake';
import { createModelAdapter, type ChatInput, type StructuredInput } from './model';
import { personalDeepSeekTransport } from './personal-deepseek';

async function transportFor(ctx: CallContext) {
  const env = getEnv();
  if ('ownerId' in ctx) {
    const key = await readDeepSeekKey(ctx);
    if (key) return personalDeepSeekTransport(key);
    if (env.AI_PROVIDER === 'deepseek') throw new AppError('deepseek_key_required');
  } else if (env.AI_PROVIDER === 'deepseek') {
    // Standalone evaluation and smoke scripts have no website account.
    return new DeepSeekTransport({ apiKey: env.DEEPSEEK_API_KEY, baseURL: env.DEEPSEEK_BASE_URL });
  }
  return new FakeLLM();
}

function configuredAdapter() {
  return createModelAdapter(transportFor, getEnv().DEEPSEEK_MODEL);
}

export function generateStructured<S extends z.ZodType>(input: StructuredInput<S>) {
  return configuredAdapter().generateStructured(input);
}

export function streamChat(input: ChatInput) {
  return configuredAdapter().streamChat(input);
}
