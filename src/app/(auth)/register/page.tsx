import { notFound } from 'next/navigation';
import { AuthForm } from '@/components/auth/auth-form';
import { isSignUpOpen } from '@/server/next/auth';
import { register } from '../actions';

export const dynamic = 'force-dynamic';

export default function RegisterPage() {
  if (!isSignUpOpen()) notFound();
  return <AuthForm mode="register" action={register} allowSignUp />;
}
