import { AudioLines, ChevronRight, MessagesSquare, Repeat2, ScanText } from 'lucide-react';
import Link from 'next/link';
import { RefreshWhilePending } from '@/components/common/refresh-while-pending';
import { actionIcons } from '@/components/review/feedback-groups';
import { comparisonPath } from '@/lib/answer-comparison';
import { formatDateTime } from '@/lib/date-format';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { uploadRecordingPath } from '@/lib/recordings';
import { actionLabels, reviewPath } from '@/lib/review-detail';
import { type SessionRecord, sessionPath, sessionProgress } from '@/lib/session-progress';

type ReviewSession = SessionRecord & {
  startedAt: Date;
  endedAt?: Date | null;
  focus?: string | null;
  guidedPractice?: boolean;
};

type PendingReview = {
  projectId: string;
  reviewId: string;
  interviewedAt: Date;
  items: {
    key: string;
    activity: keyof typeof actionLabels;
    findingIds: string[];
    instructions: string[];
  }[];
};

function reviewRow(session: ReviewSession, report: boolean) {
  const progress = sessionProgress(session);
  const kind =
    session.source === 'retake'
      ? { label: '原题复测', icon: Repeat2 }
      : session.source === 'upload'
        ? { label: '面试录音', icon: AudioLines }
        : { label: session.guidedPractice ? '单题练习' : '模拟面试', icon: MessagesSquare };
  return {
    key: session.id,
    ...kind,
    title: session.focus || kind.label,
    date: session.endedAt ?? session.startedAt,
    href:
      report && session.reviewId
        ? reviewPath(session.projectId, session.reviewId)
        : sessionPath(session),
    action: report ? '查看复盘' : progress.state === 'active' ? '继续复测' : progress.label,
  };
}

function ReviewList({
  title,
  entries,
}: {
  title: string;
  entries: ReturnType<typeof reviewRow>[];
}) {
  return (
    <Card className="grid min-w-0 gap-2">
      <h2 className="text-title font-semibold">{title}</h2>
      <ul className="divide-border-subtle @container divide-y">
        {entries.map(({ key, title, date, label, icon: Icon, href, action }) => (
          <li key={key}>
            <Link
              href={href}
              className="rounded-item hover:bg-muted focus-visible:ring-ring grid min-h-12 items-center gap-2 px-1 py-3 focus-visible:ring-2 @[270px]:grid-cols-[auto_minmax(0,1fr)_auto] @[270px]:gap-3"
            >
              <span className="bg-primary-soft text-primary-soft-foreground hidden size-9 shrink-0 place-items-center rounded-xl @[270px]:grid">
                <Icon aria-hidden className="size-4" />
              </span>
              <span className="grid min-w-0 flex-1 gap-1">
                <span className="text-body font-medium wrap-anywhere">{title}</span>
                <span className="text-caption text-muted-foreground">
                  <time dateTime={date.toISOString()}>{formatDateTime(date)}</time>
                  {title === label ? '' : ' · ' + label}
                </span>
              </span>
              <span className="text-meta text-primary-soft-foreground flex items-center gap-1 font-medium @[270px]:max-w-24 @[270px]:text-end">
                {action}
                <ChevronRight aria-hidden className="size-4 shrink-0" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function ReviewLibrary({
  projectId,
  sessions,
  pendingReviews = [],
  comparisons = [],
}: {
  projectId: string;
  sessions: ReviewSession[];
  pendingReviews?: PendingReview[];
  comparisons?: { qaItemId: string; reviewId: string }[];
}) {
  const reportRows = sessions
    .filter((session) => session.reviewId)
    .map((session) => reviewRow(session, true))
    .sort((a, b) => +b.date - +a.date);
  const workRows = sessions
    .filter((session) => {
      const { state } = sessionProgress(session);
      if (state === 'active') return session.source === 'retake';
      return state !== 'ended' && state !== 'reviewed';
    })
    .map((session) => reviewRow(session, false));

  const reports = new Map(
    sessions
      .filter((session) => session.projectId === projectId && session.reviewId)
      .map((session) => [session.reviewId!, session]),
  );
  const tasks = pendingReviews
    .filter((review) => review.projectId === projectId && reports.has(review.reviewId))
    .sort((a, b) => +b.interviewedAt - +a.interviewedAt)
    .flatMap((review) =>
      review.items.flatMap((item) => {
        const findingId = item.findingIds[0];
        if (!findingId) return [];
        return [
          {
            key: review.reviewId + ':' + item.key,
            activity: item.activity,
            href: reviewPath(projectId, review.reviewId) + '#f-' + findingId,
            date: review.interviewedAt,
            title: item.instructions[0] || actionLabels[item.activity],
          },
        ];
      }),
    );
  const recentPairs = comparisons
    .flatMap((pair) => {
      const session = reports.get(pair.reviewId);
      if (session?.source !== 'retake') return [];
      return [
        {
          ...reviewRow(session, true),
          key: pair.reviewId + ':' + pair.qaItemId,
          href: comparisonPath(projectId, pair.qaItemId, pair.reviewId),
          action: '看回答对比',
        },
      ];
    })
    .slice(0, 3);
  const hasSidebar = tasks.length > 0 || recentPairs.length > 0;

  if (!reportRows.length && !workRows.length) {
    return (
      <Card variant="raised" className="grid justify-items-center gap-4 py-12 text-center">
        <span className="bg-primary-soft text-primary-soft-foreground grid size-12 place-items-center rounded-xl">
          <ScanText aria-hidden className="size-6" />
        </span>
        <h2 className="text-title font-semibold">还没有可以复盘的回答</h2>
        <div className="flex flex-wrap justify-center gap-2">
          <Button asChild variant="primary">
            <Link href={'/projects/' + projectId + '/interviews'}>
              <MessagesSquare aria-hidden /> 去模拟面试
            </Link>
          </Button>
          <Button asChild variant="secondary">
            <Link href={uploadRecordingPath(projectId)}>
              <AudioLines aria-hidden /> 导入面试录音
            </Link>
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <div className="@container grid gap-4">
      {sessions.some((session) => sessionProgress(session).pending) && <RefreshWhilePending />}
      <div
        className={cn(
          'grid items-start gap-4',
          hasSidebar && '@[580px]:grid-cols-[minmax(0,3fr)_minmax(12rem,2fr)]',
        )}
      >
        <div className="grid min-w-0 gap-4">
          {workRows.length > 0 && <ReviewList title="进行中的事项" entries={workRows} />}
          {reportRows.length > 0 && <ReviewList title="复盘报告" entries={reportRows} />}
        </div>
        {tasks.length > 0 ? (
          <Card variant="raised" className="grid min-w-0 gap-3">
            <h2 className="text-title font-semibold">待补强</h2>
            <PendingTaskList tasks={tasks.slice(0, 3)} />
            {tasks.length > 3 && (
              <details>
                <summary className="text-meta text-primary cursor-pointer">
                  另有 {tasks.length - 3} 项
                </summary>
                <PendingTaskList tasks={tasks.slice(3)} />
              </details>
            )}
          </Card>
        ) : (
          recentPairs.length > 0 && <ReviewList title="最近同题复测" entries={recentPairs} />
        )}
      </div>
      <Button asChild variant="secondary" className="w-fit">
        <Link href={uploadRecordingPath(projectId)}>
          <AudioLines aria-hidden /> 导入面试录音
        </Link>
      </Button>
    </div>
  );
}

function PendingTaskList({
  tasks,
}: {
  tasks: {
    key: string;
    title: string;
    href: string;
    activity: keyof typeof actionLabels;
    date: Date;
  }[];
}) {
  return (
    <ul className="divide-border-subtle divide-y">
      {tasks.map(({ key, title, href, activity, date }) => {
        const Icon = actionIcons[activity];
        return (
          <li key={key}>
            <Link href={href} className="rounded-item hover:bg-muted grid min-h-12 gap-1 px-2 py-3">
              <span className="text-meta text-primary flex items-center gap-1.5 font-semibold">
                <Icon aria-hidden className="size-4 shrink-0" />
                {actionLabels[activity]}
                <ChevronRight aria-hidden className="ml-auto size-4 shrink-0" />
              </span>
              <span className="text-body wrap-anywhere">{title}</span>
              <time dateTime={date.toISOString()} className="text-caption text-muted-foreground">
                {formatDateTime(date)}
              </time>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
