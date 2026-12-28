import {
  BookOpen,
  ChevronRight,
  History,
  MessageSquareText,
  Mic,
  Repeat2,
  Upload,
} from 'lucide-react';
import Link from 'next/link';
import { ProjectDate } from '@/components/projects/document-meta';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { comparisonPath } from '@/lib/answer-comparison';
import { sessionLabel, type SessionOptions } from '@/lib/interview-session';
import { lessonPath } from '@/lib/lesson';
import { positionLabel, positionPath, type LessonPosition } from '@/lib/lesson-progress';
import { sessionPath, sessionProgress, type SessionRecord } from '@/lib/session-progress';

type Session = SessionRecord & {
  startedAt: Date;
  endedAt?: Date | null;
  focus?: string | null;
  guidedPractice?: boolean;
  session?: SessionOptions | null;
};

type Course = {
  id: string;
  title: string;
  createdAt?: Date;
  progressAt: Date | null;
  completedAt: Date | null;
  openingPosition: LessonPosition | null;
  questions?: number;
  attempts?: number;
};

const kinds = {
  mock: { label: '模拟面试', icon: Mic },
  retake: { label: '原题复测', icon: Repeat2 },
  upload: { label: '录音转写', icon: Upload },
} as const;

export const historyFilters = {
  all: '全部',
  lessons: '短课',
  interviews: '面试与复测',
  recordings: '录音',
} as const;

export function RecentSessions({
  sessions,
  courses,
  projectId,
  history,
  comparisons,
}: {
  sessions: Session[];
  courses: Course[];
  projectId: string;
  history?: keyof typeof historyFilters;
  comparisons?: Map<string, { qaItemId: string; reviewId: string }>;
}) {
  const sessionEntries = sessions.map((session) => {
    const kind =
      session.guidedPractice && session.source === 'mock'
        ? { label: '单题练习', icon: MessageSquareText }
        : (kinds[session.source as keyof typeof kinds] ?? kinds.mock);
    const { state, label } = sessionProgress(session);
    const pair = session.reviewId ? comparisons?.get(session.reviewId) : undefined;
    return {
      key: 'interview-' + session.id,
      date: session.endedAt ?? session.startedAt,
      title: session.focus || kind.label,
      kind: session.session ? sessionLabel(session.session) : kind.label,
      label: state === 'reviewed' ? '复盘' : state === 'active' ? '继续' : label,
      href: sessionPath(session),
      icon: kind.icon,
      source: session.source,
      extras: pair
        ? [{ href: comparisonPath(projectId, pair.qaItemId, pair.reviewId), label: '看同题对比' }]
        : [],
      ink:
        session.source === 'retake'
          ? 'bg-status-retested-soft text-status-retested'
          : 'bg-primary-soft text-primary-soft-foreground',
    };
  });
  const courseEntries = courses.flatMap((course) => {
    const dates = [course.createdAt, course.progressAt, course.completedAt].filter(
      (date): date is Date => date instanceof Date,
    );
    if (!dates.length) return [];
    const date = new Date(Math.max(...dates.map((value) => value.getTime())));
    const position = course.openingPosition;
    return [
      {
        key: 'lesson-' + course.id,
        date,
        title: course.title,
        kind: position && !course.completedAt ? '短课 · ' + positionLabel(position) : '短课',
        label: course.completedAt ? '回看' : position ? '继续' : '开始',
        href: position
          ? positionPath(projectId, course.id, position)
          : lessonPath(projectId, course.id),
        icon: BookOpen,
        source: 'lesson',
        extras: [
          {
            href: lessonPath(projectId, course.id) + '#classroom',
            label: '问答（' + (course.questions ?? 0) + '）',
          },
          {
            href: lessonPath(projectId, course.id) + '?step=practice#practice',
            label: '练习（' + (course.attempts ?? 0) + '）',
          },
        ],
        ink: 'bg-status-studied-soft text-status-studied',
      },
    ];
  });
  const sorted = [...sessionEntries, ...courseEntries].sort(
    (left, right) => right.date.getTime() - left.date.getTime(),
  );
  const entries = history
    ? sorted.filter(
        ({ source }) =>
          history === 'all' ||
          (history === 'lessons' && source === 'lesson') ||
          (history === 'recordings' && source === 'upload') ||
          (history === 'interviews' && source !== 'lesson' && source !== 'upload'),
      )
    : sorted.slice(0, 3);
  return (
    <Card
      id={history ? 'learning-records' : undefined}
      aria-labelledby="recent-title"
      className="grid min-w-0 gap-2 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1">
        <h2 id="recent-title" className="text-title flex items-center gap-2 font-semibold">
          <History aria-hidden className="text-primary-soft-foreground size-5" />
          {history ? '项目活动' : '最近练习'}
        </h2>
        {!history && (
          <div className="text-caption text-primary flex flex-wrap gap-x-3">
            <Link href="/learning" className="inline-flex min-h-9 items-center hover:underline">
              全部短课
            </Link>
            <Link href="/interviews" className="inline-flex min-h-9 items-center hover:underline">
              面试记录
            </Link>
          </div>
        )}
      </div>
      {entries.length ? (
        <ul className="divide-border-subtle divide-y">
          {entries.map(({ key, icon: Icon, ink, title, date, kind, label, href, extras }) => (
            <li key={key} className="min-w-0">
              <Link
                href={href}
                className="rounded-item hover:bg-muted flex min-h-11 items-center gap-2 px-1 py-3 sm:gap-3"
              >
                <span className={`grid size-8 shrink-0 place-items-center rounded-xl ${ink}`}>
                  <Icon aria-hidden className="size-4" />
                </span>
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="text-meta font-semibold wrap-anywhere">{title}</span>
                  <span className="text-caption text-subtle-foreground wrap-anywhere">
                    <ProjectDate date={date} />
                    {title === kind ? '' : ' · ' + kind}
                  </span>
                </span>
                <span className="text-caption text-primary flex max-w-[42%] shrink-0 items-center gap-0.5 text-end wrap-anywhere">
                  {label}
                  <ChevronRight aria-hidden className="size-3.5 shrink-0" />
                </span>
              </Link>
              {history && extras.length > 0 && (
                <div className="text-caption text-primary flex flex-wrap gap-x-4 ps-11 pb-3">
                  {extras.map((extra) => (
                    <Link key={extra.href} href={extra.href} className="hover:underline">
                      {extra.label}
                    </Link>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <div className="grid justify-items-start gap-3 px-1 pb-2">
          <p className="text-meta text-muted-foreground">
            {history && history !== 'all' ? '还没有这类记录' : '还没有练习记录'}
          </p>
          {history && (
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm" variant="soft">
                <Link href={'/projects/' + projectId}>去今日备战</Link>
              </Button>
              {history !== 'all' && sorted.length > 0 && (
                <Button asChild size="sm" variant="ghost">
                  <Link href={'/projects/' + projectId + '/history'}>查看全部记录</Link>
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
