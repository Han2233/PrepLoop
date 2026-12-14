'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { withPreparationHandoff, type AuthFormState } from '@/lib/auth-form';
import { Brand } from '../common/brand';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Input } from '../ui/input';

type Props = {
  mode: 'login' | 'register';
  action: (previous: AuthFormState, data: FormData) => Promise<AuthFormState>;
  allowSignUp: boolean;
  handoff?: string;
};

export function AuthForm({ mode, action, allowSignUp, handoff }: Props) {
  const [state, submit, pending] = useActionState(action, {});
  const registering = mode === 'register';
  const title = registering ? '注册账户' : '登录';
  const emailError = state.errors?.email?.[0];
  const passwordError = state.errors?.password?.[0];

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-6 py-12">
      <div className="self-start">
        <Brand />
      </div>
      <Card>
        <h1 className="text-heading mb-6 font-semibold">{title}</h1>
        <form action={submit} className="flex flex-col gap-4">
          {handoff && <input type="hidden" name="prepare" value={handoff} />}
          <div className="grid gap-1.5">
            <label htmlFor="email" className="text-body font-medium">
              邮箱
            </label>
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="username"
              defaultValue={state.email}
              required
              aria-invalid={!!emailError}
              aria-describedby={emailError ? 'email-error' : undefined}
            />
            {emailError && (
              <p id="email-error" role="alert" className="text-meta text-error-foreground">
                {emailError}
              </p>
            )}
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="password" className="text-body font-medium">
              密码
            </label>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete={registering ? 'new-password' : 'current-password'}
              required
              minLength={registering ? 8 : undefined}
              maxLength={128}
              aria-invalid={!!passwordError}
              aria-describedby={
                passwordError ? 'password-error' : registering ? 'password-hint' : undefined
              }
            />
            {passwordError ? (
              <p id="password-error" role="alert" className="text-meta text-error-foreground">
                {passwordError}
              </p>
            ) : (
              registering && (
                <p id="password-hint" className="text-meta text-muted-foreground">
                  使用 8 至 128 个字符。
                </p>
              )
            )}
          </div>
          {state.message && (
            <p role="alert" className="text-meta text-error-foreground">
              {state.message}
            </p>
          )}
          <Button type="submit" disabled={pending} aria-busy={pending}>
            {pending ? '提交中…' : title}
          </Button>
        </form>
        {(registering || allowSignUp) && (
          <p className="text-meta text-muted-foreground mt-5">
            {registering ? '已有账户？' : '还没有账户？'}{' '}
            <Link
              className="text-primary-soft-foreground inline-flex min-h-6 min-w-6 items-center underline underline-offset-4"
              href={withPreparationHandoff(registering ? '/login' : '/register', handoff)}
            >
              {registering ? '登录' : '注册账户'}
            </Link>
          </p>
        )}
      </Card>
    </main>
  );
}
