import { z } from 'zod';
import { verifyPersonalDeepSeekKey } from '../ai/personal-deepseek';
import {
  readDeepSeekKeySuffix,
  readEncryptedDeepSeekKey,
  writeDeepSeekKey,
} from '../db/repositories/deepseek-keys';
import { getEnv } from '../env';
import { AppError } from '../errors';
import type { ServiceContext } from './context';

export {
  deleteDeepSeekKey as removePersonalDeepSeekKey,
  readDeepSeekKeySuffix as personalDeepSeekKeySuffix,
} from '../db/repositories/deepseek-keys';

const keyInput = z
  .string()
  .trim()
  .min(12)
  .max(512)
  .regex(/^[!-~]+$/);

export async function accountNeedsDeepSeekKey(ctx: ServiceContext) {
  return getEnv().AI_PROVIDER === 'deepseek' && !(await readDeepSeekKeySuffix(ctx));
}

export async function requireAccountModelAccess(ctx: ServiceContext) {
  if (await accountNeedsDeepSeekKey(ctx)) {
    throw new AppError('deepseek_key_required');
  }
}

export async function savePersonalDeepSeekKey(ctx: ServiceContext, input: unknown) {
  const key = keyInput.safeParse(input);
  if (!key.success) throw new AppError('deepseek_key_format');
  const previous = await readEncryptedDeepSeekKey(ctx);
  await verifyPersonalDeepSeekKey(ctx, key.data);
  await writeDeepSeekKey(ctx, key.data, previous);
}
