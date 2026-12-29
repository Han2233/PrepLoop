import { PageHeader } from '../common/page-header';
import { ArrowUpRight, CheckCheck, AlignLeft, ListChecks, Info } from 'lucide-react';
import Link from 'next/link';
import { IssueTypeBadge } from '@/components/review/issue-type-badge';
import { ScoreDeltaPill, verdictMeta } from '@/components/review/strong-hire-diff';
import { VerdictLabel } from '@/components/review/verdict-label';
import { Card } from '@/components/ui/card';
import { ProjectDate } from '@/components/projects/document-meta';
import { versionLabel } from '@/lib/config-version';
import { reviewPath, type ReportFinding } from '@/lib/review-detail';
import { cn } from '@/lib/utils';

import { SkillStatusBadge } from '@/components/skills/skill-status-badge';
import { Button } from '@/components/ui/button';
import type { alignAnswers } from '@/lib/answer-comparison';

function Feedback({ entries, reportUrl }: { entries: ReportFinding[]; reportUrl: string }) {
  return entries.map((f) => (
    <article key={f.id} className="grid min-w-0 gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {f.issueType && <IssueTypeBadge type={f.issueType} verdict={f.verdict} />}
        {f.issueType === null && (f.verdict === 'keep' || f.verdict === 'revise') && (
          <SkillStatusBadge status="demonstrated" />
        )}
        <VerdictLabel verdict={f.verdict} showWithdrawn />
      </div>
      <p className="text-body wrap-anywhere">{f.claim || f.reason}</p>
      {f.evidence.map((e, i) => (
        <Link
          key={i}
          className="border-primary/40 text-meta text-muted-foreground hover:text-primary border-s-2 ps-3 wrap-anywhere"
          href={reportUrl + '#f-' + f.id + (i ? '/' + i : '')}
        >
          “{e.quote}” <ArrowUpRight aria-label="定位回答原话" className="inline size-3.5" />
        </Link>
      ))}
    </article>
  ));
}

export function AnswerComparison({
  projectId,
  view,
  lessons,
}: {
  projectId: string;
  view: ReturnType<typeof alignAnswers>;
  /** The lessons for the original answer's study suggestions (O1-19). */
  lessons?: React.ReactNode;
}) {
  const sides = [view.before, view.after];
  const titles = ['原回答', '本次复测'];
  const changed = view.questionChanged || view.rubricChanged;
  const noted = view.rows.filter((r) => r.before.findings.length || r.after.findings.length);
  const others = view.rows.filter((r) => !r.before.findings.length && !r.after.findings.length);
  const verified = (findings: ReportFinding[], side: typeof view.before) =>
    findings.filter(
      (f) =>
        (f.verdict === 'keep' || f.verdict === 'revise') &&
        f.evidence.some(
          (e) =>
            side.answerIds.includes(e.utteranceId) &&
            e.quote.trim() &&
            side.answer.includes(e.quote),
        ),
    );
  const improvement = !changed
    ? noted.flatMap((row) => {
        const before = verified(row.before.findings, view.before);
        const after = verified(row.after.findings, view.after);
        const priorGap = before.find((f) => f.issueType && f.issueType !== 'insufficient_context');
        const demonstration = after.find((f) => f.issueType === null);
        return priorGap &&
          demonstration &&
          !row.after.findings.some((f) => f.verdict !== 'withdraw' && f.issueType)
          ? [row]
          : [];
      })[0]
    : undefined;
  return (
    <div className="grid min-w-0 gap-6">
      <PageHeader
        title="回答对比"
        actions={lessons}
        meta={
          <div className="text-meta text-muted-foreground flex items-start gap-2">
            {changed ? (
              <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
            ) : (
              <CheckCheck aria-hidden className="text-success mt-0.5 size-4 shrink-0" />
            )}
            <p>
              {changed
                ? [
                    view.questionChanged && '题目内容或版本有变化',
                    view.rubricChanged && '评价规则或评价要点有变化',
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : '同一道题 · 相同的' + versionLabel('rubric', view.before.rubric)}
            </p>
          </div>
        }
      />
      <section className="grid gap-3">
        {view.scoreDelta && (
          <Card aria-label="评分变化与进步归因" variant="raised" className="grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-title font-semibold">评分变化</h2>
                <span className="bg-muted text-foreground text-meta rounded-full px-3 py-0.5 font-semibold tabular-nums">
                  {view.scoreDelta.previousTotal} 分 → {view.scoreDelta.currentTotal} 分
                </span>
                <ScoreDeltaPill delta={view.scoreDelta.delta} />
              </div>
              {view.before.coach && view.after.coach && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={cn(
                      'text-caption rounded-full px-2.5 py-0.5 font-medium',
                      verdictMeta[view.before.coach.barSignal.verdict].tone,
                    )}
                  >
                    原：{verdictMeta[view.before.coach.barSignal.verdict].label}
                  </span>
                  <span className="text-caption text-muted-foreground">→</span>
                  <span
                    className={cn(
                      'text-caption rounded-full px-2.5 py-0.5 font-semibold',
                      verdictMeta[view.after.coach.barSignal.verdict].tone,
                    )}
                  >
                    现：{verdictMeta[view.after.coach.barSignal.verdict].label}
                  </span>
                </div>
              )}
            </div>
            <p className="text-meta text-foreground wrap-anywhere">{view.scoreDelta.attribution}</p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {view.scoreDelta.dimensionDeltas.map((item) => (
                <div
                  key={item.key}
                  className="bg-muted/60 border-border-subtle rounded-item grid gap-0.5 border px-3 py-2"
                >
                  <span className="text-caption text-muted-foreground">{item.label}</span>
                  <div className="flex items-baseline gap-1.5 tabular-nums">
                    <span className="text-meta text-foreground font-semibold">
                      {item.previous} → {item.current}
                    </span>
                    {item.delta !== 0 && (
                      <span
                        className={cn(
                          'text-caption font-semibold',
                          item.delta > 0 ? 'text-status-demonstrated' : 'text-status-gap',
                        )}
                      >
                        ({item.delta > 0 ? `+${item.delta}` : item.delta})
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}
        <h2 className="text-title flex items-center gap-2 font-semibold">
          <ListChecks aria-hidden className="text-primary size-5" />
          按评价要点对照
        </h2>
        {(improvement ? [improvement, ...noted.filter((r) => r !== improvement)] : noted).map(
          (r) => (
            <Card
              key={r.id}
              variant={r === improvement ? 'raised' : 'default'}
              className="grid gap-4"
            >
              {r === improvement && (
                <p className="text-success text-meta flex items-center gap-2 font-semibold">
                  <CheckCheck aria-hidden className="size-4" />
                  这次讲清了什么
                </p>
              )}
              <h3 className="text-body font-semibold">
                {r.before.description === r.after.description
                  ? r.before.description
                  : '有变化的评价要点'}
              </h3>
              <div className="grid gap-4 md:grid-cols-2">
                {[r.before, r.after].map((cell, i) => (
                  <div key={i} className="grid min-w-0 content-start gap-3">
                    <h4 className="text-caption text-muted-foreground font-medium">{titles[i]}</h4>
                    {r.before.description !== r.after.description && (
                      <p className="text-meta">{cell.description ?? '本版未采用此要点'}</p>
                    )}
                    {cell.findings.length ? (
                      <Feedback
                        entries={cell.findings}
                        reportUrl={reviewPath(projectId, sides[i]!.reportId)}
                      />
                    ) : (
                      <p className="text-meta text-muted-foreground">本次没有针对该要点的评价。</p>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          ),
        )}
        {!noted.length && (
          <p className="text-meta text-muted-foreground">两份复盘均无可按要点对照的已核验反馈。</p>
        )}
        {view.unassigned.some((f) => f.length) && (
          <Card className="grid gap-3">
            <h3 className="text-body font-semibold">其他核验记录</h3>
            <div className="grid gap-4 md:grid-cols-2">
              {view.unassigned.map((entries, i) => (
                <div key={i} className="grid content-start gap-2">
                  <h4 className="text-caption text-muted-foreground">{titles[i]}</h4>
                  {entries.length ? (
                    <Feedback
                      entries={entries}
                      reportUrl={reviewPath(projectId, sides[i]!.reportId)}
                    />
                  ) : (
                    '无'
                  )}
                </div>
              ))}
            </div>
          </Card>
        )}
        {others.length > 0 && (
          <details className="rounded-item border-border border p-4">
            <summary className="text-meta cursor-pointer font-medium">
              未单独评价的要点（{others.length}）
            </summary>
            <ul className="text-meta text-muted-foreground mt-3 grid list-disc gap-2 ps-5">
              {others.map((r) => (
                <li key={r.id}>
                  {r.before.description === r.after.description
                    ? r.before.description
                    : '原回答：' +
                      (r.before.description ?? '未采用') +
                      '；本次复测：' +
                      (r.after.description ?? '未采用')}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
      <details open={!noted.length} className="rounded-item border-border border p-4">
        <summary className="text-meta cursor-pointer font-medium">查看完整回答</summary>
        {!view.questionChanged && (
          <div className="border-border-subtle mt-4 grid gap-2 border-b pb-4">
            <h2 className="text-meta text-muted-foreground flex items-center gap-2 font-medium">
              <AlignLeft aria-hidden className="size-4" />
              面试原题
            </h2>
            <p className="text-title font-medium wrap-anywhere whitespace-pre-wrap">
              {view.before.question}
            </p>
          </div>
        )}
        <div className="mt-4 grid min-w-0 gap-3 md:grid-cols-2">
          {sides.map((side, i) => (
            <Card key={side.reportId} className="grid min-w-0 content-start gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-title font-semibold">{titles[i]}</h2>
                {side.completedAt && (
                  <span className="text-caption text-muted-foreground">
                    <ProjectDate date={side.completedAt} />
                  </span>
                )}
              </div>
              {changed && (
                <p className="text-caption text-muted-foreground">
                  {versionLabel('questions', side.questionsVersion)} ·{' '}
                  {versionLabel('rubric', side.rubric)}
                </p>
              )}
              {view.questionChanged && (
                <p className="text-body font-medium wrap-anywhere">{side.question}</p>
              )}
              <p className="text-body leading-relaxed wrap-anywhere whitespace-pre-wrap">
                {side.answer}
              </p>
              <Link
                className="text-meta text-primary relative w-fit after:absolute after:-inset-y-1 hover:underline"
                href={reviewPath(projectId, side.reportId) + '#q-' + side.qaId}
              >
                {i === 0 ? '查看原场复盘' : '查看本次复测复盘'}{' '}
                <ArrowUpRight aria-hidden className="inline size-3.5" />
              </Link>
            </Card>
          ))}
        </div>
      </details>
      <div className="flex justify-end">
        <Button asChild variant="secondary">
          <Link
            href={
              '/projects/' +
              projectId +
              '?finishedReview=' +
              encodeURIComponent(view.after.reportId)
            }
          >
            今天先到这
          </Link>
        </Button>
      </div>
    </div>
  );
}
