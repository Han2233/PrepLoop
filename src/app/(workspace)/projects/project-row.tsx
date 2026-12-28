import { projectCaption, projectHeading } from '@/lib/project-heading';
import { ReviewReminder } from '@/components/projects/review-reminder';
import { ArrowRight, ChevronRight, FolderOpen } from 'lucide-react';
import Link from 'next/link';
import { ProjectDate } from '@/components/projects/document-meta';
import { formatDate } from '@/lib/date-format';
import { positionLabel } from '@/lib/lesson-progress';
import type { NextStep } from '@/server/domain/next-step';
import type { ProjectListContext } from '@/server/services/project-next-step';

/** The project's next step in one line, chosen by the same rule as the project page (O1-19). */
export function nextStepText(step: NextStep) {
  switch (step.kind) {
    case 'session_task':
      return step.label + '，查看进度与记录';
    case 'continue_interview':
      return step.retake ? '继续原题复测' : '继续进行中的面试';
    case 'continue_lesson':
      return '继续短课「' + step.title + '」· ' + positionLabel(step.position);
    case 'practice_lesson':
      return '练一题「' + step.title + '」';
    case 'view_review':
      return '查看 ' + formatDate(step.interviewAt) + '面试的复盘';
    case 'start_interview':
      return '查看今天的练习建议';
  }
}

/** One project in the list: where it stands and what to do next. */
export function ProjectRow({
  project,
  role,
  roles = [],
  context,
}: {
  project: {
    id: string;
    title: string;
    roleLabel?: string | null;
    updatedAt: Date;
    planning?: boolean;
  };
  role: string;
  roles?: readonly string[];
  context?: ProjectListContext;
}) {
  const latest = context?.latest;
  const heading = projectHeading(
    project.title,
    project.roleLabel !== undefined ? project.roleLabel : role === '正在整理方向' ? null : role,
    roles,
  );
  return (
    <Link
      href={'/projects/' + project.id}
      className="group hover:bg-muted focus-visible:ring-ring rounded-item flex min-w-0 items-center gap-4 px-5 py-4 focus-visible:ring-2"
    >
      <span className="bg-muted text-muted-foreground flex size-10 shrink-0 items-center justify-center rounded-full">
        <FolderOpen aria-hidden className="size-5" />
      </span>
      <div className="grid min-w-0 flex-1 gap-1">
        <span className="text-title line-clamp-2 font-semibold wrap-anywhere group-hover:underline">
          {heading}
        </span>
        {projectCaption(role) && !heading.includes(role) && (
          <span className="text-meta text-muted-foreground">{role}</span>
        )}
        {project.planning && (
          <span className="text-meta text-muted-foreground">
            正在规划练习路线，完成后可以开始准备
          </span>
        )}
        {context && (
          <span className="text-meta text-primary-soft-foreground flex items-start gap-1.5 font-medium wrap-anywhere">
            <ArrowRight aria-hidden className="mt-0.5 size-4 shrink-0" />
            下一步：
            {context.step.kind === 'view_review' ? (
              <ReviewReminder
                key={context.step.reviewId}
                projectId={project.id}
                reviewId={context.step.reviewId}
                fallback="查看今天的练习建议"
              >
                {nextStepText(context.step)}
              </ReviewReminder>
            ) : (
              nextStepText(context.step)
            )}
          </span>
        )}
        <span className="text-caption text-subtle-foreground flex flex-wrap gap-x-3 gap-y-0.5">
          {context &&
            (latest ? (
              <span>
                最近{latest.uploaded ? '录音' : latest.retake ? '复测' : '面试'}{' '}
                {formatDate(latest.startedAt)} · {latest.label}
              </span>
            ) : (
              <span>还没有面试</span>
            ))}
          {context?.lessonTask && (
            <span>
              {context.lessonTask === 'queued'
                ? '短课排队中'
                : context.lessonTask === 'running'
                  ? '正在准备短课'
                  : '短课生成未完成'}
            </span>
          )}
          {!!context?.pending && <span>待完成 {context.pending} 项</span>}
          <span>
            更新于 <ProjectDate date={project.updatedAt} />
          </span>
        </span>
      </div>
      <ChevronRight aria-hidden className="text-subtle-foreground size-4 shrink-0" />
    </Link>
  );
}
