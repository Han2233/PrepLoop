import { parseSetCookieHeader, toCookieOptions } from 'better-auth/cookies';
import { nextCookies } from 'better-auth/next-js';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { createAuth } from '../auth/create-auth';
import { getDb } from '../db/client';
import { requireAuthSettings } from '../env';
import { AppError } from '../errors';
import type { ServiceContext } from '../services/context';

export { isSignUpOpen } from '../env';

let auth: ReturnType<typeof createAuth> | undefined;

export function getAuth() {
  auth ??= createAuth(getDb(), requireAuthSettings(), [nextCookies()]);
  return auth;
}

/** Route public form submissions through the same origin and rate-limit checks as the HTTP API. */
export async function postAuthForm(
  path: 'sign-up/email' | 'sign-in/email' | 'sign-out',
  body: Record<string, string>,
) {
  const requestHeaders = new Headers(await headers());
  requestHeaders.delete('content-length');
  requestHeaders.set('content-type', 'application/json');
  const url = new URL(`/api/auth/${path}`, requireAuthSettings().baseURL);
  const response = await getAuth().handler(
    new Request(url, {
      method: 'POST',
      headers: requestHeaders,
      body: JSON.stringify(body),
    }),
  );
  if (response.status >= 500) throw new AppError('provider_error');
  const jar = await cookies();
  for (const header of response.headers.getSetCookie()) {
    for (const [name, attributes] of parseSetCookieHeader(header)) {
      jar.set(name, attributes.value, toCookieOptions(attributes));
    }
  }
  return response.status;
}

export async function getOwnerContext(requestHeaders: Headers): Promise<ServiceContext | null> {
  const session = await getAuth().api.getSession({ headers: requestHeaders });
  return session ? { ownerId: session.user.id, db: getDb() } : null;
}

export const requireOwner = cache(async (): Promise<ServiceContext> => {
  const ctx = await getOwnerContext(await headers());
  if (!ctx) redirect('/login');
  return ctx;
});
