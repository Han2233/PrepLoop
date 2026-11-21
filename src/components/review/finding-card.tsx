import type { ReactNode } from 'react';
import { BookOpen, ChevronDown, ExternalLink, LocateFixed, NotebookPen } from 'lucide-react';
import { actionLabels, type ReportFinding } from '@/lib/review-detail';
import { cn } from '@/lib/utils';
import { SkillStatusBadge } from '../skills/skill-status-badge';
import { Button } from '../ui/button';
import { IssueTypeBadge } from './issue-type-badge';
import { VerdictLabel } from './verdict-label';

export function FindingCard({
  entry,
  selected,
  index,
  audioLabel,
  supplementEntry,
  lessonEntry,
  onLocate,
}: {
  entry: ReportFinding;
  selected: boolean;
  index: number;
  audioLabel?: string;
  supplementEntry?: ReactNode;
  lessonEntry?: ReactNode;
  onLocate: (index: number) => void;
}) {
  const { verdict, claim, evidence, reason } = entry;
  if (verdict === 'withdraw' || verdict === 'insufficient_evidence')
    return (
      <div
        id={'feedback-' + entry.id}
        tabIndex={-1}
        className="rounded-item bg-muted grid gap-2 p-3"
      >
        <VerdictLabel verdict={verdict} showWithdrawn />
        {verdict === 'insufficient_evidence' && (
          <p className="text-meta font-medium">需要补充或澄清</p>
        )}
        {reason && <p className="text-meta text-muted-foreground wrap-anywhere">{reason}</p>}
        {supplementEntry}
      </div>
    );
  const content = (
    <>
      <span className="flex flex-wrap items-center justify-between gap-2">
        {entry.issueType ? (
          <IssueTypeBadge type={entry.issueType} verdict={verdict} />
        ) : (
          <SkillStatusBadge status="demonstrated" />
        )}
        <VerdictLabel verdict={verdict} />
      </span>
      <span className="text-body block leading-relaxed wrap-anywhere">{claim}</span>
      {evidence.length > 0 && (
        <span className="text-caption text-primary-soft-foreground inline-flex items-center gap-1.5 font-medium">
          <LocateFixed className="size-4" aria-hidden />
          {selected ? '原话已定位' : '定位回答原话'}
          {audioLabel && ' · ' + audioLabel}
        </span>
      )}
    </>
  );
  return (
    <article
      className={cn('rounded-item bg-card border', selected ? 'border-primary' : 'border-border')}
    >
      {evidence.length ? (
        <button
          type="button"
          id={'feedback-' + entry.id}
          onClick={() => onLocate(0)}
          aria-pressed={selected}
          className="hover:bg-muted/50 rounded-item grid w-full gap-3 p-4 text-left"
        >
          {content}
        </button>
      ) : (
        <div id={'feedback-' + entry.id} tabIndex={-1} className="grid gap-3 p-4">
          {content}
        </div>
      )}
      {selected && evidence.length > 1 && (
        <div aria-label="回答引文" className="flex flex-wrap gap-2 px-4 pb-3">
          {evidence.map((_, i) => (
            <Button
              key={i}
              size="sm"
              variant={i === index ? 'soft' : 'secondary'}
              aria-pressed={i === index}
              onClick={() => onLocate(i)}
            >
              引文 {i + 1}
            </Button>
          ))}
        </div>
      )}
      <div className="border-border-subtle border-t px-4">
        <details className="group">
          <summary className="text-meta text-muted-foreground hover:text-foreground flex cursor-pointer list-none items-center gap-1.5 py-3 font-medium">
            <BookOpen aria-hidden className="size-4" />
            评价依据
            <ChevronDown aria-hidden className="ml-auto size-4 group-open:rotate-180" />
          </summary>
          <div className="grid gap-3 pb-4">
            {entry.criterion && (
              <div>
                <h5 className="text-caption text-muted-foreground font-medium">岗位评价要点</h5>
                <p className="text-meta mt-1">{entry.criterion}</p>
              </div>
            )}
            {entry.demonstration && (
              <div className="rounded-item bg-muted grid gap-2 p-3">
                <h5 className="text-caption text-muted-foreground font-medium">
                  用例推演 · AI 核验
                </h5>
                <p className="text-meta wrap-anywhere">{entry.demonstration.premise}</p>
                <p className="text-meta wrap-anywhere">{entry.demonstration.steps}</p>
                <p className="text-meta font-medium wrap-anywhere">{entry.demonstration.result}</p>
              </div>
            )}
            {entry.sources.map((s) => (
              <blockquote key={s.id} className="rounded-item bg-muted grid gap-2 p-3">
                <p className="text-meta wrap-anywhere">{s.text}</p>
                <a
                  href={s.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-caption text-primary-soft-foreground inline-flex items-center gap-1 underline underline-offset-2"
                >
                  {s.title}
                  <ExternalLink aria-hidden className="size-3" />
                </a>
              </blockquote>
            ))}
            {reason && (
              <div>
                <h5 className="text-caption text-muted-foreground font-medium">核验理由</h5>
                <p className="text-meta mt-1 wrap-anywhere">{reason}</p>
              </div>
            )}
          </div>
        </details>
      </div>
      {entry.action && (
        <details className="group border-border-subtle border-t px-4">
          <summary className="text-meta text-primary-soft-foreground flex cursor-pointer list-none items-center gap-1.5 py-3 font-medium">
            <NotebookPen className="size-4" aria-hidden />
            练习建议 · {actionLabels[entry.action.type]}
            <ChevronDown className="ml-auto size-4 group-open:rotate-180" aria-hidden />
          </summary>
          <div className="grid gap-2 pb-4">
            <p className="text-body wrap-anywhere">{entry.action.instruction}</p>
            {lessonEntry}
          </div>
        </details>
      )}
      {supplementEntry}
    </article>
  );
}
