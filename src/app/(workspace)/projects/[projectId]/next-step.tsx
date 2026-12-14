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
        kicker: step.uploaded ? '下一步 · 面试录音' : '下一步 · 面试复盘',
        title: step.label,
        chips: [],
        body: noSpeech
          ? '原录音已保留。请重新上传一段能清楚听到人声的录音。'
          : proofread
            ? '核对一下谁在提问、谁在回答。确认后就能生成复盘。'
            : step.pending
              ? '可以先离开，稍后在面试记录里查看。这一页也会自动更新。'
              : '记录已保留。打开这次记录，查看原因和可以继续的操作。',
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
                    ? '查看进度'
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
        kicker: step.retake ? '下一步 · 继续原题复测' : '下一步 · 继续面试',
        title: step.retake ? '原题复测还在进行' : '上一场面试还在进行',
        chips: ['面试中不显示评价'],
        body: '从上次停下的地方继续作答，结束后自动生成逐题复盘。',
        primary: (
          <Button asChild size="lg">
            <Link href={interviewPath(projectId, step.interviewId)}>
              <Play aria-hidden />
              {step.retake ? '继续复测' : '继续面试'}
            </Link>
          </Button>
        ),
        secondary: settings,
      };
      break;
    case 'continue_lesson':
      view = {
        icon: <BookOpen aria-hidden className="size-4" />,
        kicker: '下一步 · 继续短课',
        title: step.title,
        chips: [positionLabel(step.position)],
        body: '从上次读到的地方接着学。学完可以练一道相关题，也可以先看下一课。',
        primary: (
          <Button asChild size="lg">
            <Link href={positionPath(projectId, step.lessonId, step.position)}>
              <Play aria-hidden />
              继续短课
            </Link>
          </Button>
        ),
        secondary: <StartInterview projectId={projectId} variant="ghost" label="开始模拟面试" />,
      };
      break;
    case 'view_review':
      view = {
        icon: <ScanText aria-hidden className="size-4" />,
        kicker: '下一步 · 查看复盘',
        title: formatDate(step.interviewAt) + '的面试已复盘',
        chips: reviewCounts
          ? [
              '已展现 ' + reviewCounts.demonstrated,
              '待练习 ' + reviewCounts.practice,
              '待澄清 ' + reviewCounts.clarify,
            ]
          : [],
        body: '逐题查看反馈和对应原话，找到想重新回答的那一题。',
        primary: (
          <Button asChild size="lg">
            <Link href={reviewPath(projectId, step.reviewId)}>
              <ArrowRight aria-hidden />
              查看复盘
            </Link>
          </Button>
        ),
        secondary: <StartInterview projectId={projectId} variant="ghost" label="开始新一场" />,
      };
      break;
    case 'start_interview':
      view = {
        icon: <Mic aria-hidden className="size-4" />,
        kicker: '下一步 · 模拟面试',
        title: '练一场模拟面试',
        chips: [
          ...(statuses.length ? ['路线中 ' + pending + ' 项待验证'] : []),
          '面试中不显示评价',
        ],
        body: '按岗位方向出题，面试官会根据你的回答决定是否追问。结束后自动生成逐题复盘。',
        primary: <StartInterview projectId={projectId} variant="primary" label="开始面试" />,
        secondary: settings,
      };
      break;
  }
  return (
    <Card
      variant="raised"
      aria-labelledby={today && step.kind === 'start_interview' ? undefined : 'next-title'}
      className="grid gap-6 p-5 sm:p-7 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-center"
    >
      {today && step.kind === 'start_interview' ? (
        today
      ) : (
        <div className="grid min-w-0 content-start gap-2.5">
          <p className="text-meta text-primary-soft-foreground flex items-center gap-1.5 font-semibold">
            {view.icon}
            {view.kicker}
          </p>
          <h2 id="next-title" className="text-heading leading-snug font-bold text-balance">
            {view.title}
          </h2>
          {view.chips.length > 0 && (
            <ul className="flex flex-wrap gap-1.5">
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
          <p className="text-body text-muted-foreground max-w-[56ch]">{view.body}</p>
          {preview && step.kind !== 'continue_interview' && step.kind !== 'session_task' && (
            <p className="text-caption text-subtle-foreground">新面试 · {preview}</p>
          )}
          <div className="mt-1 flex flex-wrap gap-2">
            {view.primary}
            {view.secondary}
          </div>
        </div>
      )}
      {statuses.length > 0 && (
        <div className="min-w-0 lg:justify-self-end">
          <RouteProgressRing completedLessons={completedLessons} statuses={statuses} />
        </div>
      )}
    </Card>
  );
}
