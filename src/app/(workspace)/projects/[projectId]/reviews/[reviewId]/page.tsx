import { PageHeader } from '@/components/common/page-header';
import { RefreshWhilePending } from '@/components/common/refresh-while-pending';
import { requestedSupplement } from '@/lib/fact-supplement';
import { reportSupplements } from '@/server/services/fact-supplements';
import { SupplementPanel } from './supplement-panel';
import { randomUUID } from 'node:crypto';
import { beginRetake } from '@/app/(workspace)/interviews/actions';
import { SubmitButton } from '@/components/common/submit-button';
import { comparisonPath } from '@/lib/answer-comparison';
import { versionLabel } from '@/lib/config-version';
import { formatDate } from '@/lib/date-format';
import { reportComparisons } from '@/server/services/retakes';
import {
  RotateCcw,
  Columns2,
  CalendarDays,
  FileClock,
  Flame,
  History,
  ChevronDown,
} from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { ReportReader } from '@/components/review/report-reader';
import { Button } from '@/components/ui/button';
import { recordingPath } from '@/lib/recordings';
import { interviewPath } from '@/lib/interviews';
import { requireOwner } from '@/server/next/auth';
import { reviewDetail } from '@/server/services/review-detail';
import { projectLessons } from '@/server/services/classroom';
import { reviewActionItems } from '@/server/services/action-plans';

const ids = z.object({ projectId: z.uuid(), reviewId: z.uuid() });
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
  const { items: actions, ranking } = await reviewActionItems(
    ctx,
    projectId,
    reviewId,
    report.questions,
  );
  const courses = actions.some((item) => item.activity === 'learn' && item.state === 'pending')
    ? await projectLessons(ctx, projectId)
    : [];
  // Only resume the lesson requested from this finding, never an unrelated course for the skill.
  const lessonResumes = Object.fromEntries(
    courses
      .slice()
      .reverse()
      .flatMap((course) =>
        course.source.kind === 'finding' &&
        course.source.reviewId === reviewId &&
        course.openingPosition
          ? [
              [
                course.source.findingId,
                {
                  projectId,
                  lessonId: course.id,
                  position: course.openingPosition,
                  completedAt: course.completedAt,
                },
              ] as const,
            ]
          : [],
      ),
  );
  return (
    <div className="grid min-w-0 gap-6">
      <PageHeader
        title={report.questions.some((question) => question.original) ? '原题复测复盘' : '面试复盘'}
        actions={
          <>
            <Button asChild variant="ghost" size="sm">
              <Link href={'/projects/' + projectId + '/reviews'}>全部复盘</Link>
            </Button>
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
          </>
        }
        meta={
          <>
            {report.completedAt && (
              <time
                dateTime={report.completedAt.toISOString()}
                className="inline-flex items-center gap-1.5"
              >
                <CalendarDays className="size-3.5" aria-hidden />
                {formatDate(report.completedAt)}
              </time>
            )}
            <details className="group">
              <summary className="hover:text-foreground flex cursor-pointer list-none items-center gap-1.5">
                <FileClock aria-hidden className="size-3.5" />
                转写第 {report.revision} 版 · {versionLabel('rubric', report.rubric)}
                <ChevronDown aria-hidden className="size-3.5 group-open:rotate-180" />
              </summary>
              <p className="mt-2">
                {versionLabel('role', report.roleVersion)}
                {report.models.length ? ' · ' + report.models.join('、') : ''}
              </p>
            </details>
          </>
        }
      />
      {(ranking === 'pending' ||
        notes.some((note) => note.status === 'queued' || note.status === 'running')) && (
        <RefreshWhilePending />
      )}
      <ReportReader
        lessonResumes={lessonResumes}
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
            .map((q) => {
              const targetReviewId = q.original?.reviewId ?? reviewId;
              const targetQaId = q.original?.qaItemId ?? q.id;
              return [
                q.id,
                <div key={q.id} className="flex flex-wrap items-center gap-2">
                  <form
                    action={beginRetake.bind(
                      null,
                      projectId,
                      targetReviewId,
                      targetQaId,
                      randomUUID(),
                    )}
                  >
                    <SubmitButton size="sm" variant="secondary" pendingLabel="正在打开原题…">
                      <RotateCcw aria-hidden />
                      重新回答
                    </SubmitButton>
                  </form>
                  <form
                    action={beginRetake.bind(
                      null,
                      projectId,
                      targetReviewId,
                      targetQaId,
                      randomUUID(),
                    )}
                  >
                    <input type="hidden" name="devilMode" value="1" />
                    <SubmitButton size="sm" variant="soft" pendingLabel="正在开启魔鬼复测…">
                      <Flame aria-hidden />
                      魔鬼复测（带追问）
                    </SubmitButton>
                  </form>
                </div>,
              ];
            }),
        )}
        comparisonControls={Object.fromEntries(
          report.questions.map((q) => [
            q.id,
            pairs
              .filter((pair) => pair.qaItemId === q.id || pair.originalQaId === q.id)
              .map((pair, i) => (
                <Button key={pair.reviewId} asChild size="sm" variant="soft">
                  <Link href={comparisonPath(projectId, pair.qaItemId, pair.reviewId)}>
                    <Columns2 aria-hidden />
                    {i ? '较早的回答对比' : '查看回答对比'}
                  </Link>
                </Button>
              )),
          ]),
        )}
        actions={actions}
        ranking={ranking}
        recordingId={report.recordingId}
        coachSummary={report.coachSummary}
        key={reviewId}
        questions={report.questions}
        speech={report.speech}
      />
    </div>
  );
}
