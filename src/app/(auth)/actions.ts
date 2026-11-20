'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { type AuthFormState, credentialsSchema } from '@/lib/auth-form';
import { isSignUpOpen, postAuthForm, requireOwner } from '@/server/next/auth';

async function authenticate(mode: 'login' | 'register', form: FormData): Promise<AuthFormState> {
  const rawEmail = form.get('email');
  const email = typeof rawEmail === 'string' ? rawEmail : '';
  const input = credentialsSchema.safeParse({ email, password: form.get('password') });
  if (!input.success) return { email, errors: z.flattenError(input.error).fieldErrors };
  if (mode === 'register' && !isSignUpOpen()) return { email, message: '当前未开放注册。' };

  const status =
    mode === 'register'
      ? await postAuthForm('sign-up/email', {
          ...input.data,
          name: input.data.email.slice(0, input.data.email.indexOf('@')),
        })
      : await postAuthForm('sign-in/email', input.data);
  if (status === 429) return { email, message: '尝试次数过多，请稍后再试。' };
  if (status >= 400)
    return {
      email,
      message: mode === 'login' ? '邮箱或密码不正确。' : '暂时无法注册，请检查邮箱或尝试登录。',
    };
  redirect('/account');
}

export async function login(_previous: AuthFormState, form: FormData) {
  return authenticate('login', form);
}

export async function register(_previous: AuthFormState, form: FormData) {
  return authenticate('register', form);
}

export async function logout() {
  await requireOwner();
  const status = await postAuthForm('sign-out', {});
  if (status >= 400) throw new Error('退出登录失败，请重试。');
  redirect('/login');
}
