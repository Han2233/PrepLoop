import { PageHeader } from '@/components/common/page-header';
import { StartLesson } from '@/components/lessons/start-lesson';
import { actionIcons } from '@/components/review/feedback-groups';
import { BookOpen, ChevronRight, ListOrdered } from 'lucide-react';
import Link from 'next/link';
import { EmptyState } from '@/components/common/page-state';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { formatDateTime } from '@/lib/date-format';
import { actionLabels, reviewPath } from '@/lib/review-detail';
import { lessonPath } from '@/lib/lesson';
import { positionPath } from '@/lib/lesson-progress';
import { requireOwner } from '@/server/next/auth';
import { pendingActionsByReview } from '@/server/services/action-plans';
import { learningSpaceLessons, lessonGenerationList } from '@/server/services/classroom';
import { RecentLessons } from './recent-lessons';

export default async function LearningPage() {
  const ctx = await requireOwner();
  const [reviews, courses, generation] = await Promise.all([
    pendingActionsByReview(ctx),
    learningSpaceLessons(ctx),
    lessonGenerationList(ctx),
  ]);
  return (
    <div className="grid gap-5">
      <PageHeader title="学习空间" description="继续上次的短课，或完成面试复盘留下的练习。" />
      <RecentLessons courses={courses} generation={generation} />
      <section aria-labelledby="review-tasks" className="grid gap-3">
        <h2 id="review-tasks" className="text-title font-semibold">
          复盘待办
        </h2>
        {reviews.length ? (
          reviews.map((review) => (
            <Card
              key={review.reviewId}
              aria-label={review.projectTitle + ' · ' + formatDateTime(review.interviewedAt)}
              className="grid gap-2"
            >
              <header className="flex flex-wrap items-start justify-between gap-2">
                <div className="grid min-w-0 gap-0.5">
                  <h2 className="text-title font-semibold wrap-anywhere">{review.projectTitle}</h2>
                  <p className="text-caption text-muted-foreground">
                    <time dateTime={review.interviewedAt.toISOString()}>
                      {formatDateTime(review.interviewedAt)}
                    </time>{' '}
                    的面试 · {review.items.length} 项待做
                    {review.ranking === 'planned' && ' · 已按准备路线排序'}
                  </p>
                </div>
                <Button asChild size="sm" variant="secondary">
                  <Link href={reviewPath(review.projectId, review.reviewId)}>查看复盘</Link>
                </Button>
              </header>
              <ol className="divide-border-subtle divide-y">
                {review.items.map((item, i) => {
                  const Icon = actionIcons[item.activity];
                  const lead = item.findingIds[0]!;
                  const completed =
                    item.activity === 'learn'
                      ? courses.finished.find(
                          (course) =>
                            course.projectId === review.projectId &&
                            course.source.kind === 'finding' &&
                            course.source.reviewId === review.reviewId &&
                            item.findingIds.includes(course.source.findingId),
                        )
                      : undefined;
                  return (
                    <li
                      key={item.key}
                      className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 py-3"
                    >
                      <span className="bg-primary-soft text-primary-soft-foreground text-caption mt-0.5 grid size-7 place-items-center rounded-full font-bold tabular-nums">
                        {i + 1}
                      </span>
                      <div className="grid min-w-0 gap-1.5">
                        <h3 className="text-meta flex flex-wrap items-center gap-1.5 font-semibold">
                          <Icon aria-hidden className="text-primary-soft-foreground size-4" />
                          {completed ? '短课已完成，可以复测' : actionLabels[item.activity]}
                          {item.findingIds.length > 1 && (
                            <span className="text-caption text-muted-foreground font-normal">
                              · 合并了 {item.findingIds.length} 条建议
                            </span>
                          )}
                        </h3>
                        {item.reason && !completed && (
                          <p className="text-meta text-muted-foreground flex items-start gap-1.5 wrap-anywhere">
                            <ListOrdered aria-hidden className="mt-0.5 size-4 shrink-0" />
                            {item.reason}
                          </p>
                        )}
                        {!completed &&
                          (item.instructions.length > 1 ? (
                            <ul className="text-body grid list-disc gap-1 ps-5 leading-relaxed wrap-anywhere">
                              {item.instructions.map((text, n) => (
                                <li key={n}>{text}</li>
                              ))}
                            </ul>
                          ) : (
                            <p className="text-body leading-relaxed wrap-anywhere">
                              {item.instructions[0]}
                            </p>
                          ))}
                        <div className="flex flex-wrap items-center gap-2">
                          {completed ? (
                            <Button asChild size="sm" variant="soft">
                              <Link
                                href={
                                  completed.position
                                    ? positionPath(
                                        completed.projectId,
                                        completed.id,
                                        completed.position,
                                      )
                                    : lessonPath(completed.projectId, completed.id)
                                }
                              >
                                回看短课
                              </Link>
                            </Button>
                          ) : (
                            item.activity === 'learn' && (
                              <StartLesson
                                projectId={review.projectId}
                                source={{
                                  kind: 'finding',
                                  reviewId: review.reviewId,
                                  findingId: lead,
                                }}
                              />
                            )
                          )}
                          <Button
                            asChild
                            size="sm"
                            variant="ghost"
                            className="text-primary-soft-foreground justify-self-start"
                          >
                            <Link
                              href={reviewPath(review.projectId, review.reviewId) + '#f-' + lead}
                            >
                              查看回答原话 <ChevronRight aria-hidden />
                            </Link>
                          </Button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </Card>
          ))
        ) : (
          <Card>
            <EmptyState
              icon={BookOpen}
              title="暂时没有待处理的行动建议"
              description="复盘中有具体练习或澄清建议时，会显示在这里。"
              action={
                <Button asChild variant="soft">
                  <Link href="/interviews">查看面试记录</Link>
                </Button>
              }
            />
          </Card>
        )}
      </section>
    </div>
  );
}
