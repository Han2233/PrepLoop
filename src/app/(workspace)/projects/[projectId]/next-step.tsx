import { ReviewReminder } from '@/components/projects/review-reminder';
import { recordingPath, uploadRecordingPath } from '@/lib/recordings';
import { randomUUID } from 'node:crypto';
import { ArrowRight, BookOpen, Mic, Play, ScanText } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { begin } from '@/app/(workspace)/interviews/actions';
import { SubmitButton } from '@/components/common/submit-button';
import { RouteProgressRing } from '@/components/skills/route-progress';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { formatDate } from '@/lib/date-format';
import { interviewPath } from '@/lib/interviews';
import { positionLabel, positionPath } from '@/lib/lesson-progress';
import { reviewPath } from '@/lib/review-detail';
import type { SkillStatus } from '@/lib/review-status';
import type { NextStep } from '@/server/domain/next-step';

export type ReviewCounts = { demonstrated: number; practice: number; clarify: number };

export function StartInterview({
  projectId,
  variant,
  label,
}: {
  projectId: string;
  variant: 'primary' | 'ghost';
  label: string;
}) {
  return (
    <form action={begin.bind(null, projectId, randomUUID())}>
      <SubmitButton size="lg" variant={variant} pendingLabel="正在开始…">
        <Mic aria-hidden />
        {label}
      </SubmitButton>
    </form>
  );
}

/**
 * The page's one raised block (O1-22): the next step chosen by `chooseNextStep`, and the route's
 * skills by status. Every count comes from saved records.
 */
export function NextStepCard({
  projectId,
  step,
  finishedReview,
  focus,
  alternative,
  statuses,
  reviewCounts,
  settings,
  today,
  completedLessons,
  preview,
}: {
  projectId: string;
  /** Interview settings opened in place (O1-19). */
  settings?: ReactNode;
  today?: ReactNode;
  completedLessons?: number;
  preview?: string;
  step: NextStep;
  finishedReview?: string;
  focus?: string | null;
  alternative?: ReactNode;
  /** The route's skills, for the ring; empty when the project has no route. */
  statuses: SkillStatus[];
  reviewCounts?: ReviewCounts;
}) {
  const pending = statuses.filter((s) => s === 'unverified').length;
  let view: {
    icon: ReactNode;
    kicker: string;
    title: string;
    chips: string[];
    body: string;
    primary: ReactNode;
    secondary: ReactNode;
  };
  switch (step.kind) {
    case 'session_task': {
      const proofread = step.state === 'proofread';
      const noSpeech = step.state === 'transcription_empty';
      view = {
        icon: <ScanText aria-hidden className="size-4" />,
        kicker: step.uploaded ? '面试录音' : '回答已保存',
        title: step.label,
        chips: [],
        body: noSpeech
          ? '原录音已保留，请上传一段人声清楚的录音。'
          : proofread
            ? '确认提问人和回答人后生成复盘。'
            : step.pending
              ? '可以离开，稍后在面试记录里查看。'
              : '记录已保留，可查看原因。',
        primary: (
          <Button asChild size="lg">
            <Link
              href={
                noSpeech
                  ? uploadRecordingPath(projectId)
                  : step.uploaded
                    ? recordingPath(projectId, step.interviewId)
                    : interviewPath(projectId, step.interviewId)
              }
            >
              {noSpeech
                ? '重新上传录音'
                : proofread
                  ? '校对转写'
                  : step.pending
                    ? step.uploaded
                      ? '查看进度'
                      : '回看刚才的回答'
                    : '查看记录'}
            </Link>
          </Button>
        ),
        secondary: noSpeech ? (
          <Button asChild variant="ghost">
            <Link href={recordingPath(projectId, step.interviewId)}>查看原录音</Link>
          </Button>
        ) : null,
      };
      break;
    }
    case 'continue_interview':
      view = {
        icon: <Mic aria-hidden className="size-4" />,
        kicker: step.retake ? '原题复测' : '上次还没答完',
        title: focus || (step.retake ? '原题复测进行中' : '面试进行中'),
        chips: [],
        body: '',
        primary: (
          <Button asChild size="lg">
            <Link href={interviewPath(projectId, step.interviewId)}>
              <Play aria-hidden />
              {step.retake ? '继续复测' : '继续回答'}
            </Link>
          </Button>
        ),
        secondary: null,
      };
      break;
    case 'continue_lesson':
      view = {
        icon: <BookOpen aria-hidden className="size-4" />,
        kicker: '下一步 · 继续短课',
        title: step.title,
        chips: [positionLabel(step.position)],
        body: '',
        primary: (
          <Button asChild size="lg">
            <Link href={positionPath(projectId, step.lessonId, step.position)}>
              <Play aria-hidden />
              继续短课
            </Link>
          </Button>
        ),
        secondary: alternative,
      };
      break;
    case 'view_review':
      view = {
        icon: <ScanText aria-hidden className="size-4" />,
        kicker: '下一步 · 查看复盘',
        title: focus || formatDate(step.interviewAt) + '的面试已复盘',
        chips:
          reviewCounts &&
          (reviewCounts.demonstrated || reviewCounts.practice || reviewCounts.clarify)
            ? [
                '已展现 ' + reviewCounts.demonstrated,
                '待练习 ' + reviewCounts.practice,
                '待澄清 ' + reviewCounts.clarify,
              ]
            : [],
        body: '',
        primary: (
          <Button asChild size="lg">
            <Link href={reviewPath(projectId, step.reviewId)}>
              <ArrowRight aria-hidden />
              查看复盘
            </Link>
          </Button>
        ),
        secondary: null,
      };
      break;
    case 'practice_lesson':
    case 'start_interview':
      view = {
        icon: <Mic aria-hidden className="size-4" />,
        kicker: '下一步 · 模拟面试',
        title: '练一场模拟面试',
        chips: [
          ...(statuses.length ? ['路线中 ' + pending + ' 项待验证'] : []),
          '面试中不显示评价',
        ],
        body: preview ?? '',
        primary: <StartInterview projectId={projectId} variant="primary" label="开始面试" />,
        secondary: settings,
      };
      break;
  }

  const content = (
    <div className="flex min-w-0 flex-wrap items-center gap-3">
      <p className="text-meta text-primary-soft-foreground flex w-full items-center gap-1.5 font-semibold">
        {view.icon}
        {view.kicker}
      </p>
      <h2 className="text-feature sm:text-heading w-full leading-snug font-bold wrap-anywhere">
        {view.title}
      </h2>
      {view.chips.length > 0 && (
        <ul className="flex w-full flex-wrap gap-1.5">
          {view.chips.map((chip) => (
            <li
              key={chip}
              className="text-caption bg-card text-muted-foreground border-border rounded-full border px-2.5 py-0.5 font-semibold tabular-nums"
            >
              {chip}
            </li>
          ))}
        </ul>
      )}
      {view.body && <p className="text-meta text-muted-foreground w-full">{view.body}</p>}
      {view.primary}
      {view.secondary}
    </div>
  );
  const plan = today || content;
  return (
    <Card
      variant="raised"
      aria-label="下一步"
      className="grid gap-5 p-4 sm:p-7 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-center"
    >
      {step.kind === 'start_interview' || step.kind === 'practice_lesson' ? (
        plan
      ) : step.kind === 'view_review' && today ? (
        <ReviewReminder
          key={step.reviewId}
          projectId={projectId}
          reviewId={step.reviewId}
          finished={finishedReview === step.reviewId}
          fallback={today}
          allowLater
        >
          {content}
        </ReviewReminder>
      ) : (
        content
      )}
      {statuses.length > 0 && (
        <div className="w-full max-w-[20rem] min-w-0 justify-self-center">
          <RouteProgressRing compact completedLessons={completedLessons} statuses={statuses} />
        </div>
      )}
    </Card>
  );
}
