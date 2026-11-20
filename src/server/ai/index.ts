import type { z } from 'zod';
import { getEnv } from '../env';
import { DeepSeekTransport } from './deepseek';
import { FakeLLM } from './fake';
import { createModelAdapter, type ChatInput, type StructuredInput } from './model';

let adapter: ReturnType<typeof createModelAdapter> | undefined;
function configuredAdapter() {
  if (adapter) return adapter;
  const env = getEnv();
  const transport =
    env.AI_PROVIDER === 'deepseek'
      ? new DeepSeekTransport({ apiKey: env.DEEPSEEK_API_KEY, baseURL: env.DEEPSEEK_BASE_URL })
      : new FakeLLM();
  adapter = createModelAdapter(transport, env.DEEPSEEK_MODEL);
  return adapter;
}

export function generateStructured<S extends z.ZodType>(input: StructuredInput<S>) {
  return configuredAdapter().generateStructured(input);
}

export function streamChat(input: ChatInput) {
  return configuredAdapter().streamChat(input);
}
