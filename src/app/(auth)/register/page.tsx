import { notFound } from 'next/navigation';
import { AuthForm } from '@/components/auth/auth-form';
import { preparationHandoffSchema } from '@/lib/auth-form';
import { isSignUpOpen } from '@/server/next/auth';
import { register } from '../actions';

export const dynamic = 'force-dynamic';

export default async function RegisterPage({ searchParams }: PageProps<'/register'>) {
  if (!isSignUpOpen()) notFound();
  const handoff = preparationHandoffSchema.safeParse((await searchParams).prepare);
  return <AuthForm mode="register" action={register} allowSignUp handoff={handoff.data} />;
}
