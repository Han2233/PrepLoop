import { getEnv } from '@/server/env';
import Link from 'next/link';
import { randomUUID } from 'node:crypto';
import { beginSession } from '@/app/(workspace)/interviews/actions';
import { notFound } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { AudioLines, FileText, Mic, Play } from 'lucide-react';
import { RefreshWhilePending } from '@/components/common/refresh-while-pending';
import { PageHeader } from '@/components/common/page-header';
import { InterviewSettingsForm } from '@/components/interviews/settings-form';
import { updateInterviewSettings } from '@/app/(workspace)/account/actions';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { sessionLabel, sessionOptionsSchema } from '@/lib/interview-session';
import { interviewPath, type SettingsResult } from '@/lib/interviews';
import { projectIdSchema } from '@/lib/project-documents';
import { recordingPath } from '@/lib/recordings';
import { requireOwner } from '@/server/next/auth';
import { getInterviewSettings } from '@/server/services/account';
import { interviewAreas, listInterviews } from '@/server/services/interviews';
import { sectionQueueStopped } from '@/server/services/preparation-sections';
import { routeRefreshStatus } from '@/server/services/project-refresh';
import { activeInterview } from '@/server/services/project-next-step';
import { snapshotSchema, isInternetSnapshot } from '@/server/services/project-role';
import { projectOverview } from '@/server/services/projects';
import { sectionsPending } from '../intake-route';
import { retryPreparationIntake } from '../../intake-actions';

export default async function ProjectInterviewsPage({
  params,
  searchParams,
}: PageProps<'/projects/[projectId]/interviews'>) {
  const ctx = await requireOwner();
  const parsed = projectIdSchema.safeParse((await params).projectId);
  if (!parsed.success) notFound();
  const projectId = parsed.data;
  const [overview, interviews, settings] = await Promise.all([
    projectOverview(ctx, projectId),
    listInterviews(ctx, projectId),
    getInterviewSettings(ctx),
  ]);
  if (!overview) notFound();
  async function saveSettings(previous: SettingsResult, form: FormData) {
    'use server';

    const result = await updateInterviewSettings(previous, form);
    if (result.saved) revalidatePath('/projects/' + projectId + '/interviews');
    return result;
  }

  const planning = overview.project.intakeGoal !== null && !overview.project.intakeSnapshot;
  const refresh = planning ? null : await routeRefreshStatus(ctx, projectId);
  const snapshot = overview.project.intakeSnapshot
    ? snapshotSchema.parse(overview.project.intakeSnapshot)
    : undefined;
  const archivedScope = snapshot && !isInternetSnapshot(snapshot);
  const areas = planning || refresh || archivedScope ? [] : await interviewAreas(ctx, projectId);
  const availableTopics = areas.reduce((count, area) => count + area.count, 0);
  const sections = archivedScope ? undefined : snapshot?.sections;
  const pendingSections =
    !refresh && sectionsPending(sections) && !(await sectionQueueStopped(ctx, projectId, sections));
  const partial =
    !refresh &&
    sections &&
    (sections.audit !== 'ready' || sections.items.some((item) => item.status !== 'ready'));
  const refreshFailed = refresh?.status === 'failed' || refresh?.status === 'cancelled';
  const { notice, round: rawRound } = await searchParams;
  const parsedRound = sessionOptionsSchema.shape.round.safeParse(rawRound);
  const initialRound = parsedRound.success ? parsedRound.data : 'combined';
  const active = activeInterview(
    interviews.filter((session) => session.source === 'mock' && !session.guidedPractice),
  );

  return (
    <div className="@container grid gap-5">
      {(archivedScope || notice === 'internet-role') && (
        <Card role="alert" className="grid gap-2">
          <p className="text-body">目前只支持互联网岗位。请选择互联网岗位项目开始面试。</p>
          <Button asChild variant="soft" className="w-fit">
            <Link href="/projects">查看项目</Link>
          </Button>
        </Card>
      )}
      {(pendingSections || (refresh && !refreshFailed)) && <RefreshWhilePending />}
      <PageHeader title="模拟面试" className="sr-only" />
      <div className="grid items-start gap-5 @[768px]:grid-cols-[minmax(0,3fr)_minmax(12rem,2fr)]">
        <Card variant="raised" className="grid gap-4">
          <div className="grid gap-2">
            <h2 className="text-title flex items-center gap-2 font-semibold">
              <Mic aria-hidden className="text-primary-soft-foreground size-5" />
              {active
                ? active.earlierRoute || refresh
                  ? '上次面试沿用原资料'
                  : '有一场面试尚未结束'
                : '开始一场模拟面试'}
            </h2>
            {active?.session && (
              <p className="text-meta text-muted-foreground">{sessionLabel(active.session)}</p>
            )}
            {partial && availableTopics > 0 && (
              <p className="text-meta text-muted-foreground" role="status">
                {availableTopics} 道已就绪，其他板块可稍后再练。
              </p>
            )}
            {planning && (
              <p className="text-meta text-muted-foreground">准备路线生成后即可开始。</p>
            )}
            {refresh && (
              <p className="text-meta text-muted-foreground" role="status">
                {refreshFailed
                  ? '准备路线更新失败。重试后即可开始新面试。'
                  : '正在按新资料更新准备路线。'}
              </p>
            )}
            {!planning && !refresh && availableTopics === 0 && (
              <p className="text-meta text-muted-foreground">准备好考点后即可开始。</p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 empty:hidden">
            {active && (
              <Button asChild size="lg">
                <Link href={interviewPath(projectId, active.id)}>
                  <Play aria-hidden />
                  继续面试
                </Link>
              </Button>
            )}
            {(planning || refresh || partial || availableTopics === 0) && (
              <Button asChild variant="soft">
                <Link href={'/projects/' + projectId}>
                  {pendingSections && availableTopics > 0 ? '等其余板块' : '查看面试准备'}
                </Link>
              </Button>
            )}
            {refreshFailed && refresh?.lastError !== 'internet_role_required' && (
              <form action={retryPreparationIntake.bind(null, projectId)}>
                <Button type="submit" variant="soft">
                  重试更新
                </Button>
              </form>
            )}
          </div>
          <div className="grid gap-3">
            <h3 className="sr-only">面试设置</h3>
            <InterviewSettingsForm
              initial={settings}
              initialRound={initialRound}
              availableTopics={availableTopics}
              action={saveSettings}
              sessionAreas={areas}
              allowAdvanceReview={getEnv().REVIEW_ADVANCE_ENABLED === 'true'}
              returning={interviews.some(
                (session) =>
                  session.source === 'mock' &&
                  !session.guidedPractice &&
                  session.session?.round !== 'hr' &&
                  session.endedAt,
              )}
              start={
                availableTopics === 0 || notice === 'internet-role'
                  ? undefined
                  : {
                      action: beginSession.bind(null, projectId, randomUUID()),
                      label: active ? '另开一场' : partial ? '先练已备好的题' : '开始面试',
                      secondary: !!active,
                    }
              }
            />
          </div>
        </Card>
        <div className="grid gap-4">
          {!planning && !refresh && !archivedScope && (
            <Card className="grid gap-2">
              <h2 className="text-title flex items-center gap-2 font-semibold">
                <FileText aria-hidden className="text-primary-soft-foreground size-5" />
                用面经模拟
              </h2>
              <Button asChild variant="soft" className="w-fit">
                <Link href={'/projects/' + projectId + '/interviews/material'}>上传面经</Link>
              </Button>
            </Card>
          )}
          <Card className="grid gap-3">
            <h2 className="text-title flex items-center gap-2 font-semibold">
              <AudioLines aria-hidden className="text-primary-soft-foreground size-5" />
              导入面试录音
            </h2>
            <p className="text-meta text-muted-foreground">上传已有录音，校对转写后生成复盘。</p>
            <div className="flex flex-wrap gap-2">
              {!planning && !refresh && (
                <Button asChild variant="soft">
                  <Link href={recordingPath(projectId, 'new')}>上传录音</Link>
                </Button>
              )}
              <Button asChild variant="ghost">
                <Link href={'/projects/' + projectId + '/history?kind=recordings'}>
                  查看录音记录
                </Link>
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
