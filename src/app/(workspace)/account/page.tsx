import { LogOut, Mail } from 'lucide-react';
import { notFound } from 'next/navigation';
import { SubmitButton } from '@/components/common/submit-button';
import { Card } from '@/components/ui/card';
import { requireOwner } from '@/server/next/auth';
import {
  getAccountProfile,
  getInterviewSettings,
  getNarrationSettings,
} from '@/server/services/account';
import { InterviewSettingsForm } from '@/components/interviews/settings-form';
import { NarrationSettingsForm } from '@/components/interviews/narration-settings';
import { updateInterviewSettings, updateNarrationSettings } from './actions';
import { logout } from '@/app/(auth)/actions';

export default async function AccountPage() {
  const ctx = await requireOwner();
  const [profile, settings, narration] = await Promise.all([
    getAccountProfile(ctx, ctx.ownerId),
    getInterviewSettings(ctx),
    getNarrationSettings(ctx),
  ]);
  if (!profile) notFound();
  return (
    <>
      <h1 className="text-heading font-semibold">我的账户</h1>
      <Card id="interview-settings" className="grid max-w-2xl scroll-mt-4 gap-4">
        <header className="grid gap-1">
          <h2 className="text-title font-semibold">面试设置</h2>
          <p className="text-meta text-muted-foreground">
            用于之后新开的模拟面试。面试官会根据回答决定是否追问。
          </p>
        </header>
        <InterviewSettingsForm initial={settings} action={updateInterviewSettings} />
      </Card>
      <Card id="voice-settings" className="grid max-w-2xl scroll-mt-4 gap-4">
        <h2 className="text-title font-semibold">朗读设置</h2>
        <NarrationSettingsForm initial={narration} action={updateNarrationSettings} />
      </Card>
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
