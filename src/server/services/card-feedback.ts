import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { publicCards } from '../domain/public-bank';
import { cardFlag } from '../domain/public-card';
import { getEnv } from '../env';

/** One empty marker per day, category and public version, never per user or session. */
export async function flagPublicCard(input: unknown, storage = getEnv().STORAGE_DIR) {
  const parsed = cardFlag.safeParse(input);
  if (!parsed.success) return false;
  const { id, version, category } = parsed.data;
  if (!publicCards.some((card) => card.id === id && card.version === version)) return false;
  const directory = join(storage, 'card-feedback');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const day = new Date().toISOString().slice(0, 10);
  const file = [day, id, version, category].join('_') + '.flag';
  try {
    await writeFile(join(directory, file), '', { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
  }
  return true;
}
