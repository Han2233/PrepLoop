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
import { Card } from '@/components/ui/card';
import { lessonPath } from '@/lib/lesson';
import { positionLabel, positionPath, type LessonPosition } from '@/lib/lesson-progress';
import { sessionPath, sessionProgress, type SessionRecord } from '@/lib/session-progress';

type Session = SessionRecord & {
  startedAt: Date;
  endedAt?: Date | null;
  focus?: string | null;
  guidedPractice?: boolean;
};

type Course = {
  id: string;
  title: string;
  createdAt?: Date;
  progressAt: Date | null;
  completedAt: Date | null;
  openingPosition: LessonPosition | null;
};

const kinds = {
  mock: { label: '模拟面试', icon: Mic },
  retake: { label: '原题复测', icon: Repeat2 },
  upload: { label: '录音转写', icon: Upload },
} as const;

export function RecentSessions({
  sessions,
  courses,
  projectId,
}: {
  sessions: Session[];
  courses: Course[];
  projectId: string;
}) {
  const sessionEntries = sessions.map((session) => {
    const kind =
      session.guidedPractice && session.source === 'mock'
        ? { label: '单题练习', icon: MessageSquareText }
        : (kinds[session.source as keyof typeof kinds] ?? kinds.mock);
    const { state, label } = sessionProgress(session);
    return {
      key: 'interview-' + session.id,
      date: session.endedAt ?? session.startedAt,
      title: session.focus || kind.label,
      kind: kind.label,
      label: state === 'reviewed' ? '复盘' : state === 'active' ? '继续' : label,
      href: sessionPath(session),
      icon: kind.icon,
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
        ink: 'bg-status-studied-soft text-status-studied',
      },
    ];
  });
  const entries = [...sessionEntries, ...courseEntries]
    .sort((left, right) => right.date.getTime() - left.date.getTime())
    .slice(0, 3);
  return (
    <Card aria-labelledby="recent-title" className="grid min-w-0 gap-2 p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1">
        <h2 id="recent-title" className="text-title flex items-center gap-2 font-semibold">
          <History aria-hidden className="text-primary-soft-foreground size-5" />
          最近练习
        </h2>
        <div className="text-caption text-primary flex flex-wrap gap-x-3">
          <Link href="/learning" className="inline-flex min-h-9 items-center hover:underline">
            全部短课
          </Link>
          <Link href="/interviews" className="inline-flex min-h-9 items-center hover:underline">
            面试记录
          </Link>
        </div>
      </div>
      {entries.length ? (
        <ul className="divide-border-subtle divide-y">
          {entries.map(({ key, icon: Icon, ink, title, date, kind, label, href }) => (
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
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-meta text-muted-foreground px-1 pb-2">还没有练习记录</p>
      )}
    </Card>
  );
}
