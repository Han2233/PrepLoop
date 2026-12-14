'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import {
  type AuthFormState,
  credentialsSchema,
  preparationHandoffSchema,
  withPreparationHandoff,
} from '@/lib/auth-form';
import { AppError, publicError } from '@/server/errors';
import { logEvent } from '@/server/logger';
import { isSignUpOpen, postAuthForm, requireOwner } from '@/server/next/auth';

async function authenticate(mode: 'login' | 'register', form: FormData): Promise<AuthFormState> {
  const rawEmail = form.get('email');
  const email = typeof rawEmail === 'string' ? rawEmail : '';
  const input = credentialsSchema.safeParse({ email, password: form.get('password') });
  if (!input.success) return { email, errors: z.flattenError(input.error).fieldErrors };
  try {
    if (mode === 'register' && !isSignUpOpen()) throw new AppError('signup_closed');
    const status =
      mode === 'register'
        ? await postAuthForm('sign-up/email', {
            ...input.data,
            name: input.data.email.slice(0, input.data.email.indexOf('@')),
          })
        : await postAuthForm('sign-in/email', input.data);
    if (status === 429) throw new AppError('rate_limited');
    if (status >= 400) throw new AppError(mode === 'login' ? 'login_failed' : 'signup_failed');
  } catch (error) {
    const failure = publicError(error);
    if (failure.status >= 500)
      logEvent({
        event: 'request.failed',
        operation: mode === 'login' ? 'auth.login' : 'auth.register',
        code: failure.code,
      });
    return { email, message: failure.message };
  }
  const handoff = preparationHandoffSchema.safeParse(form.get('prepare'));
  redirect(withPreparationHandoff('/projects', handoff.data));
}

export async function login(_previous: AuthFormState, form: FormData) {
  return authenticate('login', form);
}

export async function register(_previous: AuthFormState, form: FormData) {
  return authenticate('register', form);
}

export async function logout() {
  await requireOwner();
  try {
    const status = await postAuthForm('sign-out', {});
    if (status >= 400) throw new AppError('provider_error');
  } catch (error) {
    const { code } = publicError(error);
    logEvent({ event: 'request.failed', operation: 'auth.logout', code });
    throw new AppError(code);
  }
  redirect('/login');
}
