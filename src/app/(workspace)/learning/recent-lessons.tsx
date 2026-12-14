import { BookOpen } from 'lucide-react';
import Link from 'next/link';
import { EmptyState } from '@/components/common/page-state';
import { RefreshWhilePending } from '@/components/common/refresh-while-pending';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { formatDateTime } from '@/lib/date-format';
import { lessonPath } from '@/lib/lesson';
import { positionLabel, positionPath } from '@/lib/lesson-progress';
import type { learningSpaceLessons, lessonGenerationList } from '@/server/services/classroom';

type RecentCourses = Awaited<ReturnType<typeof learningSpaceLessons>>;
type Course = RecentCourses['inProgress'][number];
type Generation = Awaited<ReturnType<typeof lessonGenerationList>>[number];

const generationStatus = {
  queued: ['排队中', '查看进度'],
  running: ['生成中', '查看进度'],
  failed: ['生成失败', '查看原因'],
  cancelled: ['已取消', '查看详情'],
} as const;

function CourseRows({ courses }: { courses: Course[] }) {
  return (
    <ul className="border-border-subtle divide-border-subtle divide-y border-t">
      {courses.map((course) => {
        const { id, projectId, position, completedAt } = course;
        const href = position ? positionPath(projectId, id, position) : lessonPath(projectId, id);
        return (
          <li key={id} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <div className="grid min-w-0 flex-1 basis-40 gap-0.5 wrap-anywhere">
              <p className="text-body font-medium">{course.title}</p>
              <p className="text-caption text-muted-foreground">
                {course.projectTitle}
                {completedAt ? (
                  <>
                    {' '}
                    · 完成于{' '}
                    <time dateTime={completedAt.toISOString()}>{formatDateTime(completedAt)}</time>
                  </>
                ) : (
                  position && ' · ' + positionLabel(position)
                )}
              </p>
            </div>
            <Button asChild size="sm" variant="soft">
              <Link href={href}>
                {completedAt ? '回看短课' : position ? '继续短课' : '打开短课'}
              </Link>
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

export function RecentLessons({
  courses,
  generation,
}: {
  courses: RecentCourses;
  generation: Generation[];
}) {
  const { inProgress, finished, ready } = courses;
  return (
    <section aria-labelledby="my-lessons" className="grid min-w-0 gap-3">
      <h2 id="my-lessons" className="text-title grid gap-1 font-semibold">
        我的短课
      </h2>
      {inProgress.length + finished.length + ready.length + generation.length === 0 && (
        <Card>
          <EmptyState
            icon={BookOpen}
            title="还没有短课"
            description="在项目的准备路线里选一个想学的考点，就能开始。"
            action={
              <Button asChild variant="soft">
                <Link href="/projects">打开项目</Link>
              </Button>
            }
          />
        </Card>
      )}
      {(inProgress.length > 0 || ready.length > 0) && (
        <Card className="grid gap-3">
          <h3 className="text-meta font-semibold">{inProgress.length ? '接着上次学' : '待开始'}</h3>
          <CourseRows courses={[...inProgress, ...ready]} />
        </Card>
      )}
      {generation.length > 0 && (
        <Card className="grid gap-3">
          <h3 className="text-meta font-semibold">短课生成记录</h3>
          {generation.some(({ status }) => status === 'queued' || status === 'running') && (
            <RefreshWhilePending />
          )}
          <ul className="border-border-subtle divide-border-subtle divide-y border-t">
            {generation.map((job) => {
              const [status, label] = generationStatus[job.status];
              return (
                <li key={job.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div className="grid min-w-0 flex-1 basis-40 gap-0.5 wrap-anywhere">
                    <p className="text-body font-medium">{job.projectTitle}</p>
                    <p className="text-caption text-muted-foreground">
                      {job.source.kind === 'finding' ? '复盘后的短课' : '面试准备短课'} · {status}
                      {' · '}
                      <time dateTime={job.updatedAt.toISOString()}>
                        {formatDateTime(job.updatedAt)}
                      </time>
                    </p>
                  </div>
                  <Button asChild size="sm" variant="secondary">
                    <Link href={lessonPath(job.projectId, job.id)}>{label}</Link>
                  </Button>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      {finished.length > 0 && (
        <Card className="grid gap-3">
          <h3 className="text-meta font-semibold">已完成的课程</h3>
          <CourseRows courses={finished} />
        </Card>
      )}
    </section>
  );
}
