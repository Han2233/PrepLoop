import { AuthForm } from '@/components/auth/auth-form';
import { preparationHandoffSchema } from '@/lib/auth-form';
import { isSignUpOpen } from '@/server/next/auth';
import { login } from '../actions';

export const dynamic = 'force-dynamic';

export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
  const handoff = preparationHandoffSchema.safeParse((await searchParams).prepare);
  return (
    <AuthForm mode="login" action={login} allowSignUp={isSignUpOpen()} handoff={handoff.data} />
  );
}
