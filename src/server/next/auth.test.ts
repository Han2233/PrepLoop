import { randomBytes, randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { afterEach, expect, vi } from 'vitest';
import { z } from 'zod';
import { login, logout } from '@/app/(auth)/actions';
import { GET } from '@/app/api/accounts/[accountId]/route';
import { POST as authPost } from '@/app/api/auth/[...all]/route';
import type { AppDatabase } from '@/server/db/client';
import { databaseTest } from '@/server/db/testing/database-test';
import { requireOwner } from './auth';

const { database, readHeaders, writeCookies } = vi.hoisted(() => ({
  database: vi.fn<() => AppDatabase>(),
  readHeaders: vi.fn<() => Headers>(),
  writeCookies: vi.fn<() => NextResponse['cookies']>(),
}));
vi.mock('@/server/db/client', () => ({ getDb: database }));
vi.mock('next/headers', () => ({
  headers: async () => readHeaders(),
  cookies: async () => writeCookies(),
}));
afterEach(() => vi.unstubAllEnvs());

const origin = 'http://localhost:3000';
function post(path: string, body: Record<string, string>, cookie = '') {
  return authPost(
    new Request(`${origin}/api/auth/${path}`, {
      method: 'POST',
      headers: { origin, cookie, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
}

function profile(accountId: string, cookie: string, query = '') {
  return GET(new Request(`${origin}/api/accounts/${accountId}${query}`, { headers: { cookie } }), {
    params: Promise.resolve({ accountId }),
  });
}

function cookieFrom(response: Response) {
  return response.headers
    .getSetCookie()
    .map((value) => value.split(';', 1)[0])
    .join('; ');
}

databaseTest(
  'account requests use the signed-in owner and logout revokes the session',
  { timeout: 20000 },
  async ({ db }) => {
    database.mockReturnValue(db);
    vi.stubEnv('BETTER_AUTH_URL', origin);
    vi.stubEnv('BETTER_AUTH_SECRET', randomBytes(32).toString('hex'));
    vi.stubEnv('AUTH_ALLOW_SIGNUP', 'true');
    readHeaders.mockReturnValue(new Headers({ origin }));
    const formResponse = new NextResponse();
    writeCookies.mockReturnValue(formResponse.cookies);
    await expect(requireOwner()).rejects.toMatchObject({
      digest: expect.stringContaining('/login'),
    });
    const anonymous = await profile(randomUUID(), '');
    expect(anonymous.status).toBe(401);
    expect(anonymous.headers.get('cache-control')).toContain('no-store');

    const first = { name: 'First', email: 'first@example.test', password: randomUUID() };
    const second = { name: 'Second', email: 'second@example.test', password: randomUUID() };
    const userResponse = z.object({ user: z.object({ id: z.uuid() }) });
    const registered = await post('sign-up/email', first);
    expect(registered.status).toBe(200);
    const firstId = userResponse.parse(await registered.json()).user.id;
    const secondResponse = await post('sign-up/email', second);
    expect(secondResponse.status).toBe(200);
    const secondId = userResponse.parse(await secondResponse.json()).user.id;

    const cookie = cookieFrom(registered);
    const own = await profile(firstId, cookie);
    expect(own.status).toBe(200);
    expect(await own.json()).toEqual({
      id: firstId,
      email: first.email,
      displayName: first.name,
      role: 'member',
    });
    const other = await profile(secondId, cookie, `?ownerId=${secondId}`);
    const missing = await profile(randomUUID(), cookie);
    expect(other.status).toBe(404);
    expect(other.headers.get('cache-control')).toContain('no-store');
    expect(missing.status).toBe(404);
    expect(await other.json()).toEqual(await missing.json());

    readHeaders.mockReturnValue(new Headers({ origin, cookie }));
    await expect(logout()).rejects.toMatchObject({ digest: expect.stringContaining('/login') });
    expect((await profile(firstId, cookie)).status).toBe(401);
    readHeaders.mockReturnValue(new Headers({ origin }));
    const form = new FormData();
    form.set('email', first.email);
    form.set('password', randomUUID());
    expect(await login({}, form)).toMatchObject({ message: '邮箱或密码不正确。' });
    form.set('password', first.password);
    form.set('prepare', 'abc0123456789defabc0123456789def');
    await expect(login({}, form)).rejects.toMatchObject({
      digest: expect.stringContaining('/projects?prepare=abc0123456789defabc0123456789def'),
    });
    expect((await profile(firstId, cookieFrom(formResponse))).status).toBe(200);
  },
);
