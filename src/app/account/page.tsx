import { notFound } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { requireOwner } from '@/server/next/auth';
import { getAccountProfile } from '@/server/services/account';
import { logout } from '../(auth)/actions';

export default async function AccountPage() {
  const ctx = await requireOwner();
  const profile = await getAccountProfile(ctx, ctx.ownerId);
  if (!profile) notFound();

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-6 py-12">
      <h1 className="text-heading font-semibold">我的账户</h1>
      <section className="rounded-card border-border bg-card grid gap-5 border p-5">
        <dl className="grid gap-1">
          <dt className="text-meta text-muted-foreground">登录邮箱</dt>
          <dd className="text-body break-all">{profile.email}</dd>
        </dl>
        <form action={logout}>
          <Button type="submit">退出登录</Button>
        </form>
      </section>
    </main>
  );
}
