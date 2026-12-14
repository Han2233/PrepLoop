import { PageHeader } from '@/components/common/page-header';
import { ChevronRight, History } from 'lucide-react';
import Link from 'next/link';
import { EmptyState } from '@/components/common/page-state';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { formatDateTime } from '@/lib/date-format';
import { sessionPath, sessionProgress } from '@/lib/session-progress';
import { uploadRecordingPath } from '@/lib/recordings';
import { RefreshWhilePending } from '@/components/common/refresh-while-pending';
import { requireOwner } from '@/server/next/auth';
import { listInterviews } from '@/server/services/interviews';

export default async function InterviewsPage() {
  const rows = await listInterviews(await requireOwner());
  return (
    <>
      {rows.some((row) => sessionProgress(row).pending) && <RefreshWhilePending />}
      <PageHeader title="面试记录" />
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
              const { state, label } = sessionProgress(row);
              return (
                <li key={row.id} className="flex flex-wrap items-center gap-x-2">
                  <Link
                    className="hover:bg-muted flex min-w-0 flex-1 flex-wrap items-center justify-between gap-3 rounded-lg px-2 py-3 wrap-anywhere"
                    href={sessionPath(row)}
                  >
                    <span className="grid gap-1">
                      <span className="text-body font-semibold">{row.projectTitle}</span>
                      <time
                        className="text-caption text-muted-foreground"
                        dateTime={row.startedAt.toISOString()}
                      >
                        {formatDateTime(row.startedAt)} ·{' '}
                        {uploaded ? '外部录音' : row.source === 'retake' ? '原题复测' : '模拟面试'}
                      </time>
                    </span>
                    <span className="text-meta text-primary-soft-foreground flex items-center gap-1">
                      {state === 'reviewed' ? '查看复盘' : state === 'active' ? '继续面试' : label}
                      <ChevronRight aria-hidden className="size-4" />
                    </span>
                  </Link>
                  {state === 'transcription_empty' && (
                    <Button asChild size="sm" variant="soft">
                      <Link href={uploadRecordingPath(row.projectId)}>重新上传录音</Link>
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
