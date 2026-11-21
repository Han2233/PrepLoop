import { ChevronRight, History } from 'lucide-react';
import Link from 'next/link';
import { EmptyState } from '@/components/common/page-state';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { recordingPath } from '@/lib/recordings';
import { interviewPath } from '@/lib/interviews';
import { reviewPath } from '@/lib/review-detail';
import { requireOwner } from '@/server/next/auth';
import { listInterviews } from '@/server/services/interviews';

const date = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Hong_Kong',
});
export default async function InterviewsPage() {
  const rows = await listInterviews(await requireOwner());
  return (
    <>
      <h1 className="text-heading font-semibold">面试记录</h1>
      <Card>
        {!rows.length ? (
          <EmptyState
            icon={History}
            title="还没有面试记录"
            description="从准备项目开始一次模拟面试。"
            action={
              <Button asChild variant="soft">
                <Link href="/projects">查看准备项目</Link>
              </Button>
            }
          />
        ) : (
          <ul className="divide-border-subtle divide-y">
            {rows.map((row) => {
              const uploaded = row.source === 'upload';
              const ended = row.status === 'completed' || row.status === 'abandoned';
              return (
                <li key={row.id}>
                  <Link
                    className="hover:bg-muted flex flex-wrap items-center justify-between gap-3 rounded-lg px-2 py-3"
                    href={
                      row.reviewId
                        ? reviewPath(row.projectId, row.reviewId)
                        : uploaded
                          ? recordingPath(row.projectId, row.id)
                          : interviewPath(row.projectId, row.id)
                    }
                  >
                    <span className="grid gap-1">
                      <span className="text-body font-semibold">{row.projectTitle}</span>
                      <time
                        className="text-caption text-muted-foreground"
                        dateTime={row.startedAt.toISOString()}
                      >
                        {date.format(row.startedAt)} ·{' '}
                        {uploaded ? '外部录音' : row.source === 'retake' ? '原题复测' : '模拟面试'}
                      </time>
                    </span>
                    <span className="text-meta text-primary-soft-foreground flex items-center gap-1">
                      {row.reviewId
                        ? '查看复盘'
                        : uploaded
                          ? '查看转写'
                          : ended
                            ? '查看问答'
                            : '继续面试'}
                      <ChevronRight aria-hidden className="size-4" />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
