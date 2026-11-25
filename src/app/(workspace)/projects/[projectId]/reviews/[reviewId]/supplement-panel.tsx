import { randomUUID } from 'node:crypto';
import Link from 'next/link';
import { JobProgress } from '@/components/common/job-progress';
import { SubmitButton } from '@/components/common/submit-button';
import { ProjectDate } from '@/components/projects/document-meta';
import { SupplementForm } from '@/components/review/supplement-form';
import { supplementLabels, type SupplementKind } from '@/lib/fact-supplement';
import type { reportSupplements } from '@/server/services/fact-supplements';
import { retryNote, saveNote } from './supplement-actions';

type Note = Awaited<ReturnType<typeof reportSupplements>>[number];
export function SupplementPanel({
  projectId,
  reviewId,
  findingId,
  kind,
  correctionUrl,
  notes,
}: {
  projectId: string;
  reviewId: string;
  findingId: string;
  kind: SupplementKind;
  correctionUrl: string | null;
  notes: Note[];
}) {
  const source = { projectId, reviewId, findingId };
  return (
    <section
      aria-label={supplementLabels[kind]}
      className="border-border-subtle grid gap-4 border-t pt-3"
    >
      {notes.map((note) => (
        <article
          key={note.id}
          id={'supplement-' + note.id}
          tabIndex={-1}
          className="grid scroll-mt-4 gap-2"
        >
          <header className="text-caption text-muted-foreground flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-medium">用户事后补充 · {supplementLabels[note.kind]}</h3>
            <ProjectDate date={note.createdAt} />
          </header>
          <blockquote className="bg-muted rounded-item text-body p-3 wrap-anywhere whitespace-pre-wrap">
            {note.text}
          </blockquote>
          {note.analysis ? (
            <div className="grid gap-2">
              <h3 className="text-meta font-semibold">结合补充后的分析</h3>
              <p className="text-body wrap-anywhere">{note.analysis.output.interpretation}</p>
              {note.analysis.output.nextStep && (
                <p className="text-meta text-muted-foreground wrap-anywhere">
                  <strong>下一步　</strong>
                  {note.analysis.output.nextStep}
                </p>
              )}
              <details>
                <summary className="text-caption text-muted-foreground cursor-pointer">
                  查看分析依据
                </summary>
                <p className="text-meta mt-2 wrap-anywhere">
                  补充原文　“{note.analysis.output.supplementQuote}”
                </p>
                <p className="text-caption text-muted-foreground mt-1">
                  分析模型　{note.analysis.responseModel ?? note.analysis.requestedModel}
                </p>
              </details>
            </div>
          ) : note.status === 'failed' || note.status === 'cancelled' ? (
            <JobProgress
              status="failed"
              step="重新分析"
              errorCode={note.lastError}
              reason="分析未完成，补充内容已保存。"
              action={
                <form action={retryNote.bind(null, { ...source, id: note.id })}>
                  <SubmitButton variant="secondary" size="sm" pendingLabel="正在重试…">
                    重试分析
                  </SubmitButton>
                </form>
              }
            />
          ) : (
            <JobProgress
              status={note.status === 'running' ? 'running' : 'queued'}
              step="正在准备补充分析"
            />
          )}
        </article>
      ))}
      {kind === 'clarification' && correctionUrl && (
        <Link
          className="text-meta text-primary w-fit underline underline-offset-4"
          href={correctionUrl}
        >
          核对录音与转写
        </Link>
      )}
      <SupplementForm kind={kind} action={saveNote.bind(null, { ...source, id: randomUUID() })} />
    </section>
  );
}
