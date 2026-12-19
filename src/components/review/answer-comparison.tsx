import { projectCaption } from '@/lib/project-heading';
import { PageHeader } from '../common/page-header';
import { ArrowUpRight, CheckCheck, AlignLeft, ListChecks, Info } from 'lucide-react';
import Link from 'next/link';
import { IssueTypeBadge } from '@/components/review/issue-type-badge';
import { VerdictLabel } from '@/components/review/verdict-label';
import { Card } from '@/components/ui/card';
import { ProjectDate } from '@/components/projects/document-meta';
import { versionLabel } from '@/lib/config-version';
import { reviewPath, type ReportFinding } from '@/lib/review-detail';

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
  view: ReturnType<typeof alignAnswers> & { projectTitle: string };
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
          ? [{ row, priorGap, demonstration }]
          : [];
      })[0]
    : undefined;
  return (
    <div className="grid min-w-0 gap-6">
      <PageHeader
        eyebrow={projectCaption(view.projectTitle)}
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
      {improvement && (
        <Card variant="raised" className="grid gap-3">
          <h2 className="text-title flex items-center gap-2 font-semibold">
            <CheckCheck aria-hidden className="text-success size-5" />
            这次讲清了什么
          </h2>
          <h3 className="text-body font-semibold">{improvement.row.after.description}</h3>
          <div className="grid gap-3 md:grid-cols-2">
            {[improvement.priorGap, improvement.demonstration].map((entry, i) => (
              <div key={i} className="grid gap-2">
                <h4 className="text-meta text-muted-foreground">{titles[i]}</h4>
                <Feedback entries={[entry]} reportUrl={reviewPath(projectId, sides[i]!.reportId)} />
              </div>
            ))}
          </div>
        </Card>
      )}
      <section className="grid gap-3" aria-label="两次回答">
        {!view.questionChanged && (
          <div className="border-border-subtle grid gap-2 border-b pb-4">
            <h2 className="text-meta text-muted-foreground flex items-center gap-2 font-medium">
              <AlignLeft aria-hidden className="size-4" />
              面试原题
            </h2>
            <p className="text-title font-medium wrap-anywhere whitespace-pre-wrap">
              {view.before.question}
            </p>
          </div>
        )}
        <div className="grid min-w-0 gap-3 md:grid-cols-2">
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
                查看这次复盘 <ArrowUpRight aria-hidden className="inline size-3.5" />
              </Link>
            </Card>
          ))}
        </div>
      </section>
      <section className="grid gap-3">
        <h2 className="text-title flex items-center gap-2 font-semibold">
          <ListChecks aria-hidden className="text-primary size-5" />
          按评价要点对照
        </h2>
        {noted.map((r) => (
          <Card key={r.id} className="grid gap-4">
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
        ))}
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
