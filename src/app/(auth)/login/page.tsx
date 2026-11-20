import { AuthForm } from '@/components/auth/auth-form';
import { isSignUpOpen } from '@/server/next/auth';
import { login } from '../actions';

export const dynamic = 'force-dynamic';

export default function LoginPage() {
  return <AuthForm mode="login" action={login} allowSignUp={isSignUpOpen()} />;
}
