'use client';

import { ArrowLeft, ArrowRight, BookOpen, ListChecks } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { Card } from '../ui/card';

type Chapter = { id: string; title: string };
function stepUrl(id: string, anchor = 'lesson-step', explain = false) {
  const reveal = explain ? '&explain=1' : '';
  return '?step=' + encodeURIComponent(id) + reveal + '#' + anchor;
}
export function LessonReader({
  chapters,
  at,
  diagramStepId,
  practiceEnabled,
  panel,
  sources,
  chat,
}: {
  chapters: Chapter[];
  at: number;
  diagramStepId?: string;
  practiceEnabled: boolean;
  panel: ReactNode;
  sources: ReactNode;
  chat?: ReactNode;
}) {
  useEffect(() => {
    // Keep the diagram and practice bookmarks from the original single-page reader.
    const url = new URL(window.location.href);
    if (url.hash === '#practice' && !url.searchParams.has('step'))
      window.location.replace(stepUrl('practice', 'practice'));
    if (
      url.hash === '#lesson-diagram' &&
      diagramStepId &&
      (url.searchParams.get('step') !== diagramStepId ||
        (practiceEnabled && !url.searchParams.has('explain')))
    )
      window.location.replace(stepUrl(diagramStepId, 'lesson-diagram', practiceEnabled));
  }, [diagramStepId, practiceEnabled]);
  const current = chapters[at]!;
  const stepCount = chapters.filter((chapter) => chapter.id !== 'practice').length;
  const previous = chapters[at - 1];
  const next = chapters[at + 1];
  return (
    <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,720px)_minmax(14rem,1fr)]">
      <div className="text-meta text-muted-foreground flex min-w-0 items-center gap-3 lg:hidden">
        <label htmlFor="lesson-chapter" className="shrink-0">
          课程目录
        </label>
        <select
          id="lesson-chapter"
          className="border-input bg-card text-foreground h-9 min-w-0 flex-1 rounded-lg border px-2"
          value={current.id}
          onChange={(e) => window.location.assign(stepUrl(e.target.value))}
        >
          {chapters.map((chapter, i) => (
            <option key={chapter.id} value={chapter.id}>
              {chapter.id === 'practice' ? chapter.title : i + 1 + '. ' + chapter.title}
            </option>
          ))}
        </select>
        {diagramStepId && (
          <Link
            href={stepUrl(diagramStepId, 'lesson-diagram', practiceEnabled)}
            prefetch={false}
            className="text-primary-soft-foreground inline-flex min-h-6 shrink-0 items-center gap-1"
          >
            <BookOpen aria-hidden className="size-4" />
            看图示
          </Link>
        )}
      </div>
      <div className="grid min-w-0 gap-4">
        <Card
          id="lesson-step"
          key={current.id}
          className="grid min-w-0 gap-4"
          aria-label={current.title}
        >
          <header className="grid gap-1">
            <p className="text-caption text-muted-foreground">
              {current.id === 'practice'
                ? '课程结尾'
                : '第 ' + (at + 1) + ' 步 · 共 ' + stepCount + ' 步'}
            </p>
            <h2 className="text-heading scroll-mt-5 font-semibold">{current.title}</h2>
          </header>
          {panel}
          <nav
            className="border-border-subtle flex items-center justify-between gap-3 border-t pt-4"
            aria-label="切换学习步骤"
          >
            {previous && (
              <Button asChild variant="secondary" size="sm">
                <Link href={stepUrl(previous.id)}>
                  <ArrowLeft aria-hidden />
                  上一步
                </Link>
              </Button>
            )}
            {next && (
              <Button asChild size="sm" className="ml-auto">
                <Link href={stepUrl(next.id)}>
                  {next.id === 'practice' ? '进入课后练习' : '下一步'}
                  <ArrowRight aria-hidden />
                </Link>
              </Button>
            )}
          </nav>
        </Card>
        {chat}
        {sources}
      </div>
      <Card className="hidden gap-3 lg:sticky lg:top-4 lg:grid">
        <h2 className="text-title font-semibold">课程目录</h2>
        <nav aria-label="课程目录" className="grid gap-1">
          {chapters.map((chapter, i) => (
            <Link
              key={chapter.id}
              href={stepUrl(chapter.id)}
              aria-current={at === i ? 'step' : undefined}
              className={cn(
                'text-meta flex items-baseline gap-2 rounded-lg px-3 py-2',
                at === i
                  ? 'bg-primary-soft text-primary-soft-foreground font-medium'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {chapter.id === 'practice' ? (
                <ListChecks aria-hidden className="size-4 shrink-0 self-center" />
              ) : (
                <span aria-hidden className="w-4 shrink-0 tabular-nums">
                  {i + 1}.
                </span>
              )}
              {chapter.title}
            </Link>
          ))}
        </nav>
        {diagramStepId && (
          <Link
            href={stepUrl(diagramStepId, 'lesson-diagram', practiceEnabled)}
            prefetch={false}
            className="text-meta text-primary-soft-foreground inline-flex min-h-6 w-fit items-center gap-2"
          >
            <BookOpen aria-hidden className="size-4" />
            看图示
          </Link>
        )}
      </Card>
    </div>
  );
}
