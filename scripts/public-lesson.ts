import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { getEnv } from '../src/server/env';
import {
  buildPublicEdition,
  editionHash,
  editionPath,
  publicCourseSpec,
  verifyEdition,
} from '../src/server/services/public-lessons';

async function main() {
  const id = process.argv[2];
  if (
    !id ||
    process.argv.length !== 3 ||
    getEnv().AI_PROVIDER !== 'deepseek' ||
    !getEnv().DEEPSEEK_API_KEY
  )
    throw new Error('Supply one public card ID and configure DeepSeek for offline authoring.');
  const spec = await publicCourseSpec(id);
  if (existsSync(editionPath(spec.key))) throw new Error('This edition already exists.');
  // This is an offline authoring deadline. It does not change the learner's generation budget.
  const result = await buildPublicEdition(spec, AbortSignal.timeout(900000), (stats) =>
    console.info(JSON.stringify({ id, ...stats })),
  );
  const body = JSON.stringify(result, null, 2) + '\n';
  const digest = editionHash(body);
  if (result.model === 'fake' || !verifyEdition(spec, body, digest))
    throw new Error('Unable to verify the public lesson.');
  const path = editionPath(spec.key);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, body, { flag: 'wx', mode: 0o600 });
  console.info(
    JSON.stringify({
      id,
      path,
      digest,
      costUsd: result.costUsd,
      calls: result.calls,
      approved: false,
    }),
  );
}
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.name : 'Failed', 'Public lesson was not published.');
  process.exitCode = 1;
});
