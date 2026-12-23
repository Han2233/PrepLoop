'use client';

import { useId, useState, type ReactNode } from 'react';
import { BookOpen, ChevronDown, ExternalLink, LocateFixed, PenLine, Tag } from 'lucide-react';
import { actionLabels, type ReportFinding } from '@/lib/review-detail';
import { cn } from '@/lib/utils';
import { SkillStatusBadge } from '../skills/skill-status-badge';
import { EvidenceHighlight } from './evidence-highlight';
import { IssueTypeBadge } from './issue-type-badge';
import { VerdictLabel } from './verdict-label';

const selectedRing = 'border-primary ring-selection-ring ring-3';

/**
 * One feedback card (frontend.md 3.2, O1-29): issue type, skill and verdict, the claim, the
 * quoted answer spans with their time (each locates the quote in the transcript), the practice
 * advice, and a footer with the grounds and the follow-up action.
 */
export function FindingCard({
  entry,
  selected,
  index,
  audioLabels = [],
  supplementEntry,
  actionEntry,
  onLocate,
}: {
  entry: ReportFinding;
  selected: boolean;
  index: number;
  /** Where each quote sits in the recording, in the order of `entry.evidence`. */
  audioLabels?: (string | undefined)[];
  supplementEntry?: ReactNode;
  actionEntry?: ReactNode;
  onLocate: (index: number) => void;
}) {
  const [basisOpen, setBasisOpen] = useState(false);
  const basisId = useId();
  const { verdict, claim, evidence, reason, action } = entry;
  if (verdict === 'withdraw')
    return (
      <div
        id={'feedback-' + entry.id}
        tabIndex={-1}
        className="rounded-item bg-muted grid gap-2 p-3"
      >
        <VerdictLabel verdict={verdict} showWithdrawn />
        {reason && <p className="text-meta text-muted-foreground wrap-anywhere">{reason}</p>}
      </div>
    );
  if (entry.materialUnverified)
    return (
      <article
        id={'feedback-' + entry.id}
        tabIndex={-1}
        className="rounded-item bg-muted grid gap-2 p-3"
      >
        <p className="text-body font-medium">材料未核实</p>
        <p className="text-meta text-muted-foreground">
          这条评价没有可靠的题面依据，不计入练习结果。
        </p>
      </article>
    );
  if (verdict === 'insufficient_evidence')
    return (
      <article
        id={'feedback-' + entry.id}
        tabIndex={-1}
        aria-label="需要补充或澄清的反馈"
        className={cn(
          'rounded-card bg-muted grid scroll-mt-4 gap-3 border border-transparent p-5 outline-none',
          selected && selectedRing,
        )}
      >
        <VerdictLabel verdict={verdict} />
        <p className="text-body font-medium">需要补充或澄清</p>
        {reason && <p className="text-meta text-muted-foreground wrap-anywhere">{reason}</p>}
        {supplementEntry}
      </article>
    );
  const hasBasis = Boolean(
    entry.criterion || entry.demonstration || entry.sources.length || reason,
  );
  return (
    <article
      id={'feedback-' + entry.id}
      tabIndex={-1}
      aria-label={entry.skill ? entry.skill + '的反馈' : '反馈'}
      className={cn(
        'rounded-card border-card-border bg-card shadow-card grid scroll-mt-4 gap-3 border p-5 outline-none',
        selected && selectedRing,
      )}
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
        {entry.issueType ? (
          <IssueTypeBadge type={entry.issueType} verdict={verdict} />
        ) : (
          <SkillStatusBadge status="demonstrated" />
        )}
        {entry.skill && (
          <span className="text-caption text-muted-foreground inline-flex min-w-0 items-center gap-1 wrap-anywhere">
            <Tag aria-hidden className="size-3.5 shrink-0" />
            {entry.skill}
          </span>
        )}
        <span className="sm:ml-auto">
          <VerdictLabel verdict={verdict} />
        </span>
      </div>
      <p className="text-body leading-relaxed wrap-anywhere">{claim}</p>
      {evidence.length > 0 && (
        <ul aria-label="回答原话" className="grid gap-2">
          {evidence.map((span, i) => {
            const located = selected && i === index;
            const label = audioLabels[i] ?? (evidence.length > 1 ? '引文 ' + (i + 1) : '原话');
            return (
              <li key={span.utteranceId + ':' + span.charStart}>
                <button
                  type="button"
                  aria-pressed={located}
                  onClick={() => onLocate(i)}
                  className="bg-muted hover:border-border-strong grid w-full items-baseline gap-x-2.5 gap-y-0.5 rounded-lg border border-transparent px-3 py-2.5 text-left sm:grid-cols-[auto_minmax(0,1fr)]"
                >
                  <span className="text-caption text-primary-soft-foreground inline-flex items-center gap-1 font-semibold tabular-nums">
                    <LocateFixed aria-hidden className="size-3.5 shrink-0" />
                    {label}
                  </span>
                  <span className="text-meta leading-relaxed wrap-anywhere">
                    <EvidenceHighlight active={located} verdict={verdict}>
                      {span.quote}
                    </EvidenceHighlight>
                  </span>
                  <span className="text-caption text-subtle-foreground sm:col-start-2">
                    {located ? '原话已定位' : '定位回答原话'}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {action && (
        <p className="text-meta flex items-start gap-2 wrap-anywhere">
          <PenLine aria-hidden className="text-primary-soft-foreground mt-0.5 size-4 shrink-0" />
          <span>
            <strong className="mr-1 font-semibold">练习建议 · {actionLabels[action.type]}</strong>
            {action.instruction}
          </span>
        </p>
      )}
      {(hasBasis || actionEntry) && (
        <div className="border-border-subtle flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          {hasBasis ? (
            <button
              type="button"
              aria-expanded={basisOpen}
              aria-controls={basisId}
              onClick={() => setBasisOpen(!basisOpen)}
              className="text-meta text-muted-foreground hover:text-foreground hover:bg-muted -ml-2 inline-flex min-h-[30px] items-center gap-1.5 rounded-full px-2 font-medium"
            >
              <BookOpen aria-hidden className="size-4" />
              评价依据
              <ChevronDown aria-hidden className={cn('size-4', basisOpen && 'rotate-180')} />
            </button>
          ) : (
            <span />
          )}
          {actionEntry}
        </div>
      )}
      {hasBasis && (
        <div id={basisId} hidden={!basisOpen} className="bg-muted grid gap-3 rounded-lg p-3.5">
          {entry.criterion && (
            <div>
              <h3 className="text-caption text-muted-foreground font-semibold">岗位评价要点</h3>
              <p className="text-meta mt-1 wrap-anywhere">{entry.criterion}</p>
            </div>
          )}
          {entry.demonstration && (
            <div className="grid gap-1">
              <h3 className="text-caption text-muted-foreground font-semibold">
                用例推演 · AI 核验
              </h3>
              <p className="text-meta wrap-anywhere">{entry.demonstration.premise}</p>
              <p className="text-meta wrap-anywhere">{entry.demonstration.steps}</p>
              <p className="text-meta font-medium wrap-anywhere">{entry.demonstration.result}</p>
            </div>
          )}
          {entry.sources.map((s) => (
            <blockquote key={s.id} className="bg-card rounded-item grid gap-2 p-3">
              <p className="text-meta wrap-anywhere">{s.text}</p>
              <a
                href={s.url}
                target="_blank"
                rel="noreferrer"
                className="text-caption text-primary-soft-foreground inline-flex min-h-6 w-fit items-center gap-1 underline underline-offset-2"
              >
                {s.title}
                <ExternalLink aria-hidden className="size-3" />
              </a>
            </blockquote>
          ))}
          {reason && (
            <div>
              <h3 className="text-caption text-muted-foreground font-semibold">核验理由</h3>
              <p className="text-meta mt-1 wrap-anywhere">{reason}</p>
            </div>
          )}
        </div>
      )}
      {supplementEntry}
    </article>
  );
}
