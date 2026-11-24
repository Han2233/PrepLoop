import { readFile } from 'node:fs/promises';
import { load } from 'js-yaml';
import { expect, it } from 'vitest';

it('passes the deployment signup switch to the web service with a closed default', async () => {
  const file = new URL('../compose.production.yml', import.meta.url);
  const compose = load(await readFile(file, 'utf8'));
  expect(compose).toMatchObject({
    services: { web: { environment: { AUTH_ALLOW_SIGNUP: '${AUTH_ALLOW_SIGNUP:-false}' } } },
  });
});
