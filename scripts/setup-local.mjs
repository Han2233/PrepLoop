import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const template = await readFile('.env.example', 'utf8');
const placeholder = /^# BETTER_AUTH_SECRET=$/m;
if (!placeholder.test(template)) throw new Error('Missing authentication secret in .env.example.');
const local = template.replace(
  placeholder,
  'BETTER_AUTH_SECRET=' + randomBytes(32).toString('hex'),
);
try {
  await writeFile('.env.local', local, { flag: 'wx', mode: 0o600 });
  console.info('Created .env.local for this checkout.');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.info('Using the existing .env.local.');
}
