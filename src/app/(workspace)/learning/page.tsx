import { StartLesson } from '@/components/lessons/start-lesson';
import { BookOpen, ChevronRight, CircleHelp, Mic, NotebookPen } from 'lucide-react';
import Link from 'next/link';
import { EmptyState } from '@/components/common/page-state';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { actionLabels, reviewPath } from '@/lib/review-detail';
import { requireOwner } from '@/server/next/auth';
import { listPendingReviewActions } from '@/server/services/reviews';

const icons = { learn: BookOpen, re_answer: Mic, supply_facts: NotebookPen, clarify: CircleHelp };
const activities = Object.keys(actionLabels) as (keyof typeof actionLabels)[];
const date = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Hong_Kong',
});

export default async function LearningPage() {
  const tasks = await listPendingReviewActions(await requireOwner());
  return (
    <div className="grid gap-5">
      <header className="grid gap-1">
        <h1 className="text-heading font-semibold">学习空间</h1>
        <p className="text-meta text-muted-foreground">
          按每场面试的最新复盘整理待处理的行动建议。
        </p>
      </header>
      {tasks.length ? (
        activities.map((type) => {
          const group = tasks.filter((task) => task.activity === type);
          if (!group.length) return null;
          const Icon = icons[type];
          const label = actionLabels[type];
          return (
            <Card key={type} aria-label={label}>
              <h2 className="text-title mb-2 flex items-center gap-2 font-semibold">
                <Icon className="text-primary size-5" aria-hidden />
                {label}
              </h2>
              <ul className="divide-border-subtle divide-y">
                {group.map((task) => (
                  <li key={task.findingId} className="grid gap-1.5 py-3">
                    <p className="text-caption text-muted-foreground flex flex-wrap gap-x-3">
                      <span>{task.projectTitle}</span>
                      <time dateTime={task.interviewedAt.toISOString()}>
                        {date.format(task.interviewedAt)}
                      </time>
                    </p>
                    <p className="text-body leading-relaxed wrap-anywhere">{task.instruction}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      {type === 'learn' && (
                        <StartLesson
                          projectId={task.projectId}
                          source={{
                            kind: 'finding',
                            reviewId: task.reviewId,
                            findingId: task.findingId,
                          }}
                        />
                      )}
                      <Button
                        asChild
                        size="sm"
                        variant="ghost"
                        className="text-primary-soft-foreground justify-self-start"
                      >
                        <Link
                          href={reviewPath(task.projectId, task.reviewId) + '#f-' + task.findingId}
                        >
                          查看回答原话 <ChevronRight aria-hidden />
                        </Link>
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          );
        })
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
    </div>
  );
}
