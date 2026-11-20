import { LogOut, Mail } from 'lucide-react';
import { notFound } from 'next/navigation';
import { SubmitButton } from '@/components/common/submit-button';
import { Card } from '@/components/ui/card';
import { requireOwner } from '@/server/next/auth';
import { getAccountProfile } from '@/server/services/account';
import { logout } from '@/app/(auth)/actions';

export default async function AccountPage() {
  const ctx = await requireOwner();
  const profile = await getAccountProfile(ctx, ctx.ownerId);
  if (!profile) notFound();
  return (
    <>
      <h1 className="text-heading font-semibold">我的账户</h1>
      <Card className="grid max-w-2xl gap-5">
        <div className="flex items-center gap-3">
          <span className="bg-primary-soft text-primary-soft-foreground grid size-10 shrink-0 place-items-center rounded-full">
            <Mail aria-hidden className="size-5" />
          </span>
          <dl className="grid gap-0.5">
            <dt className="text-meta text-muted-foreground">登录邮箱</dt>
            <dd className="text-body font-medium break-all">{profile.email}</dd>
          </dl>
        </div>
        <form action={logout} className="border-border-subtle border-t pt-4">
          <SubmitButton variant="secondary" pendingLabel="正在退出…">
            <LogOut aria-hidden />
            退出登录
          </SubmitButton>
        </form>
      </Card>
    </>
  );
}
