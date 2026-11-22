import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { getEnv, requireAuthSettings } from '../../env';
import { AppError } from '../../errors';
import type { ServiceContext } from '../../services/context';
import { deepseekKeys } from '../schema/deepseek-keys';

const ivBytes = 12;
const tagBytes = 16;

function encryptionKey() {
  return Buffer.from(
    hkdfSync(
      'sha256',
      requireAuthSettings(getEnv()).secret,
      '',
      'PrepLoop/DeepSeek/accounts/v1',
      32,
    ),
  );
}

export async function readDeepSeekKeySuffix(ctx: ServiceContext) {
  const [row] = await ctx.db
    .select({ suffix: deepseekKeys.suffix })
    .from(deepseekKeys)
    .where(eq(deepseekKeys.ownerId, ctx.ownerId));
  return row?.suffix ?? null;
}

export async function readEncryptedDeepSeekKey(ctx: ServiceContext) {
  const [row] = await ctx.db
    .select({ encryptedKey: deepseekKeys.encryptedKey })
    .from(deepseekKeys)
    .where(eq(deepseekKeys.ownerId, ctx.ownerId));
  return row?.encryptedKey ?? null;
}

export async function writeDeepSeekKey(ctx: ServiceContext, key: string, previous: string | null) {
  const iv = randomBytes(ivBytes);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAAD(Buffer.from(ctx.ownerId));
  const ciphertext = Buffer.concat([cipher.update(key, 'utf8'), cipher.final()]);
  const sealed = Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
  const values = { encryptedKey: 'v1.' + sealed.toString('base64url'), suffix: key.slice(-4) };
  // A slow verification must not restore a key removed or replaced meanwhile.
  const returning = { ownerId: deepseekKeys.ownerId };
  const [saved] = await (previous === null
    ? ctx.db
        .insert(deepseekKeys)
        .values({ ownerId: ctx.ownerId, ...values })
        .onConflictDoNothing({ target: deepseekKeys.ownerId })
        .returning(returning)
    : ctx.db
        .update(deepseekKeys)
        .set(values)
        .where(and(eq(deepseekKeys.ownerId, ctx.ownerId), eq(deepseekKeys.encryptedKey, previous)))
        .returning(returning));
  if (!saved) throw new AppError('conflict');
}

export async function readDeepSeekKey(ctx: ServiceContext) {
  const encrypted = await readEncryptedDeepSeekKey(ctx);
  if (encrypted === null) return null;
  const secret = encryptionKey();
  try {
    if (!encrypted.startsWith('v1.')) throw new Error('Unknown key format');
    const sealed = Buffer.from(encrypted.slice(3), 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', secret, sealed.subarray(0, ivBytes));
    decipher.setAAD(Buffer.from(ctx.ownerId));
    decipher.setAuthTag(sealed.subarray(ivBytes, ivBytes + tagBytes));
    return Buffer.concat([
      decipher.update(sealed.subarray(ivBytes + tagBytes)),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    throw new AppError('deepseek_key_unreadable');
  }
}

export async function deleteDeepSeekKey(ctx: ServiceContext) {
  await ctx.db.delete(deepseekKeys).where(eq(deepseekKeys.ownerId, ctx.ownerId));
}
