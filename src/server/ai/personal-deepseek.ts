import { getEnv } from '../env';
import { AppError } from '../errors';
import type { ServiceContext } from '../services/context';
import {
  accountCallError,
  callError,
  finishAttempt,
  newAttempt,
  observeFrame,
} from './call-record';
import { generationParams } from './config';
import { DeepSeekTransport } from './deepseek';
import { preparePrompt } from './prompt';
import type { ModelRequest } from './types';

export function personalDeepSeekTransport(apiKey: string) {
  // Personal credentials are issued by DeepSeek and are only sent to its official endpoint.
  return new DeepSeekTransport({ apiKey, baseURL: 'https://api.deepseek.com' });
}

export async function verifyPersonalDeepSeekKey(ctx: ServiceContext, apiKey: string) {
  const { system, promptRef } = preparePrompt({
    id: 'account.verify-deepseek-key',
    version: '1',
    template: 'This is a connection check. Reply OK.',
  });
  const request: ModelRequest = {
    purpose: 'account.verify_key',
    model: getEnv().DEEPSEEK_MODEL,
    params: generationParams('account.verify_key', 'text'),
    system,
    messages: [{ role: 'user', content: 'OK?' }],
  };
  const row = newAttempt('deepseek', request, promptRef, ctx);
  try {
    // An accepted completion authenticates the key even if the one-token reply is truncated.
    observeFrame(
      row,
      await personalDeepSeekTransport(apiKey).complete(request, AbortSignal.timeout(15_000)),
    );
  } catch (cause) {
    const error = callError(cause);
    await finishAttempt(ctx, row, error);
    const failure = accountCallError(ctx, error);
    if (failure instanceof AppError) throw failure;
    throw new AppError('deepseek_key_unavailable');
  }
  await finishAttempt(ctx, row);
}
