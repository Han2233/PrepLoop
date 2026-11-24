import { PageHeader } from '@/components/common/page-header';
import Link from 'next/link';
import { LibraryBig, LogOut, Mail } from 'lucide-react';
import { notFound } from 'next/navigation';
import { SubmitButton } from '@/components/common/submit-button';
import { Card } from '@/components/ui/card';
import { requireOwner } from '@/server/next/auth';
import { personalDeepSeekKeySuffix } from '@/server/services/deepseek-keys';
import { DeepSeekKeyForm } from '@/components/account/deepseek-key-form';
import {
  getAccountProfile,
  getInterviewSettings,
  getLessonPracticePreference,
  getNarrationSettings,
} from '@/server/services/account';
import { InterviewSettingsForm } from '@/components/interviews/settings-form';
import { NarrationSettingsForm } from '@/components/interviews/narration-settings';
import {
  updateDeepSeekKey,
  updateInterviewSettings,
  updateLessonPracticePreference,
  updateNarrationSettings,
} from './actions';
import { PracticeSwitch } from '@/components/lessons/practice-switch';
import { logout } from '@/app/(auth)/actions';

export default async function AccountPage() {
  const ctx = await requireOwner();
  const [profile, settings, narration, lessonPracticeEnabled, keySuffix] = await Promise.all([
    getAccountProfile(ctx, ctx.ownerId),
    getInterviewSettings(ctx),
    getNarrationSettings(ctx),
    getLessonPracticePreference(ctx),
    personalDeepSeekKeySuffix(ctx),
  ]);
  if (!profile) notFound();
  return (
    <>
      <PageHeader title="我的账户" />
      <DeepSeekKeyForm suffix={keySuffix} action={updateDeepSeekKey} />
      <Card className="grid max-w-2xl gap-2">
        <h2 className="text-title font-semibold">
          <Link
            href="/account/materials"
            className="text-primary inline-flex min-h-6 items-center gap-2 hover:underline"
          >
            <LibraryBig aria-hidden className="size-5" />
            补充我的题库
          </Link>
        </h2>
        <p className="text-meta text-muted-foreground">
          上传面经或学习资料，让 DeepSeek 整理成自己的练习考点。
        </p>
      </Card>
      <Card className="grid max-w-2xl gap-3">
        <h2 className="text-title font-semibold">短课设置</h2>
        <p className="text-meta text-muted-foreground">
          平时直接看图听讲。想边学边练时，打开课堂练习。这个选择适用于所有短课。
        </p>
        <PracticeSwitch
          enabled={lessonPracticeEnabled}
          action={updateLessonPracticePreference.bind(null, null)}
        />
      </Card>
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
