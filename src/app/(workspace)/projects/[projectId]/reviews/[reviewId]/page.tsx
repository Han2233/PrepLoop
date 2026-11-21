import { RefreshWhilePending } from '@/components/common/refresh-while-pending';
import { requestedSupplement } from '@/lib/fact-supplement';
import { reportSupplements } from '@/server/services/fact-supplements';
import { SupplementPanel } from './supplement-panel';
import { randomUUID } from 'node:crypto';
import { beginRetake } from '@/app/(workspace)/interviews/actions';
import { SubmitButton } from '@/components/common/submit-button';
import { comparisonPath } from '@/lib/answer-comparison';
import { reportComparisons } from '@/server/services/retakes';
import { RotateCcw, Columns2, CalendarDays, FileClock, History, ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { ReportReader } from '@/components/review/report-reader';
import { Button } from '@/components/ui/button';
import { recordingPath } from '@/lib/recordings';
import { interviewPath } from '@/lib/interviews';
import { requireOwner } from '@/server/next/auth';
import { reviewDetail } from '@/server/services/review-detail';

const ids = z.object({ projectId: z.uuid(), reviewId: z.uuid() });
const date = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  timeZone: 'Asia/Hong_Kong',
});
export default async function ReportPage({
  params,
}: PageProps<'/projects/[projectId]/reviews/[reviewId]'>) {
  const ctx = await requireOwner();
  const route = ids.safeParse(await params);
  if (!route.success) notFound();
  const { projectId, reviewId } = route.data;
  const [report, pairs, notes] = await Promise.all([
    reviewDetail(ctx, projectId, reviewId),
    reportComparisons(ctx, projectId, reviewId),
    reportSupplements(ctx, projectId, reviewId),
  ]);
  if (!report) notFound();
  return (
    <div className="grid min-w-0 gap-6">
      <header className="grid gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="grid gap-1">
            <p className="text-meta text-muted-foreground">{report.projectTitle}</p>
            <h1 className="text-heading font-semibold">面试复盘</h1>
          </div>
          <Button asChild variant="secondary" size="sm">
            <Link
              href={
                report.recordingRevisionId
                  ? recordingPath(projectId, report.interviewId) +
                    '?version=' +
                    report.recordingRevisionId
                  : interviewPath(projectId, report.interviewId)
              }
            >
              <History aria-hidden />
              {report.recordingRevisionId ? '本版转写' : '本场面试'}
            </Link>
          </Button>
        </div>
        <div className="text-caption text-muted-foreground flex flex-wrap items-start gap-x-5 gap-y-2">
          {report.completedAt && (
            <time
              dateTime={report.completedAt.toISOString()}
              className="inline-flex items-center gap-1.5"
            >
              <CalendarDays className="size-3.5" aria-hidden />
              {date.format(report.completedAt)}
            </time>
          )}
          <details className="group">
            <summary className="hover:text-foreground flex cursor-pointer list-none items-center gap-1.5">
              <FileClock aria-hidden className="size-3.5" />
              转写第 {report.revision} 版 ·{' '}
              {report.rubric.startsWith('plan-') ? '项目专属评价要点' : '评价规则 ' + report.rubric}
              <ChevronDown aria-hidden className="size-3.5 group-open:rotate-180" />
            </summary>
            <p className="mt-2">
              岗位配置 {report.roleVersion}
              {report.models.length ? ' · ' + report.models.join('、') : ''}
            </p>
          </details>
        </div>
      </header>
      {notes.some((note) => note.status === 'queued' || note.status === 'running') && (
        <RefreshWhilePending />
      )}
      <ReportReader
        supplementControls={Object.fromEntries(
          report.questions.flatMap((q) =>
            q.findings.flatMap((f) => {
              const kind = requestedSupplement(f);
              return kind
                ? [
                    [
                      f.id,
                      <SupplementPanel
                        key={f.id}
                        projectId={projectId}
                        reviewId={reviewId}
                        findingId={f.id}
                        kind={kind}
                        notes={notes.filter((n) => n.findingId === f.id)}
                        correctionUrl={
                          report.recordingRevisionId
                            ? recordingPath(projectId, report.interviewId) +
                              '?version=' +
                              report.recordingRevisionId +
                              '&edit=1'
                            : null
                        }
                      />,
                    ],
                  ]
                : [];
            }),
          ),
        )}
        projectId={projectId}
        reviewId={reviewId}
        retakeControls={Object.fromEntries(
          report.questions
            .filter((q) => q.answered)
            .map((q) => [
              q.id,
              <div
                key={q.id}
                id="practice-again"
                className="flex scroll-mt-4 flex-wrap items-center gap-2"
              >
                <form
                  action={beginRetake.bind(
                    null,
                    projectId,
                    q.original?.reviewId ?? reviewId,
                    q.original?.qaItemId ?? q.id,
                    randomUUID(),
                  )}
                >
                  <SubmitButton size="sm" variant="secondary" pendingLabel="正在打开原题…">
                    <RotateCcw aria-hidden />
                    重新回答
                  </SubmitButton>
                </form>
                {pairs
                  .filter((pair) => pair.qaItemId === q.id || pair.originalQaId === q.id)
                  .map((pair, i) => (
                    <Button key={pair.reviewId} asChild size="sm" variant="soft">
                      <Link href={comparisonPath(projectId, pair.qaItemId, pair.reviewId)}>
                        <Columns2 aria-hidden />
                        {i ? '较早的回答对比' : '查看回答对比'}
                      </Link>
                    </Button>
                  ))}
              </div>,
            ]),
        )}
        recordingId={report.recordingId}
        key={reviewId}
        questions={report.questions}
        speech={report.speech}
      />
    </div>
  );
}
