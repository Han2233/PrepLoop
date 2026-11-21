'use client';

import {
  ChevronDown,
  CircleDashed,
  CornerDownRight,
  ListTree,
  MessageSquareText,
  Tag,
} from 'lucide-react';
import { useEffect, useSyncExternalStore } from 'react';
import { questionName, type ReportQuestion, type ReportSpeech } from '@/lib/review-detail';
import { cn } from '@/lib/utils';
import { Card } from '../ui/card';
import { ReportOverview } from './report-overview';
import { FindingCard } from './finding-card';
import { TranscriptView } from './transcript-view';

function subscribe(notify: () => void) {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
}
const hash = () => window.location.hash;
const initialHash = () => '';
function locateMark() {
  const mark = document.getElementById('review-quote');
  mark?.focus({ preventScroll: true });
  mark?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
}

export function ReportReader({
  questions,
  speech,
}: {
  questions: ReportQuestion[];
  speech: ReportSpeech[];
}) {
  const location = useSyncExternalStore(subscribe, hash, initialHash);
  const [fragment, number] = location.slice(1).split('/');
  const question =
    questions.find(
      (q) => fragment === 'q-' + q.id || q.findings.some((f) => fragment === 'f-' + f.id),
    ) ?? questions[0];
  const finding = question?.findings.find((f) => fragment === 'f-' + f.id);
  const index = Number(number ?? 0);
  const span = finding?.evidence[index] ?? finding?.evidence[0];
  useEffect(() => {
    if (span) locateMark();
    else if (finding) document.getElementById('feedback-' + finding.id)?.focus();
  }, [span, finding]);
  if (!question) return <Card>这份报告还没有问答记录。</Card>;
  function select(fragment: string) {
    if (window.location.hash === '#' + fragment) {
      if (fragment.startsWith('f-')) locateMark();
      return;
    }
    window.location.hash = fragment;
  }
  const visible = question.findings.filter((f) => f.verdict !== 'withdraw');
  const withdrawn = question.findings.filter((f) => f.verdict === 'withdraw');
  const skills = [...new Set(question.findings.map((f) => f.skill).filter(Boolean))];
  return (
    <>
      <ReportOverview questions={questions} onSelect={(id) => select('f-' + id)} />
      <section className="grid min-w-0 gap-4" aria-label="逐题复盘">
        <div className="grid gap-3">
          <h2 className="text-title flex items-center gap-2 font-semibold">
            <ListTree aria-hidden className="text-primary size-5" />
            逐题复盘
          </h2>
          <nav aria-label="选择主问题或追问" className="flex flex-wrap gap-2">
            {questions
              .filter((q) => !q.followUp)
              .map((main) => (
                <div
                  key={main.id}
                  className="rounded-item border-border bg-card flex max-w-full flex-wrap items-center gap-0.5 border p-1"
                >
                  {questions
                    .filter((q) => q.main === main.main)
                    .map((q) => (
                      <button
                        key={q.id}
                        title={q.focus ?? undefined}
                        type="button"
                        aria-label={questionName(q) + (q.answered ? '' : '，未作答')}
                        aria-pressed={q.id === question.id}
                        onClick={() => select('q-' + q.id)}
                        className={cn(
                          'text-meta inline-flex min-h-8 items-center gap-1 rounded-full px-3 font-medium',
                          q.id === question.id
                            ? 'bg-primary text-primary-foreground'
                            : 'text-muted-foreground hover:bg-muted',
                        )}
                      >
                        {q.followUp > 0 && <CornerDownRight aria-hidden className="size-3.5" />}
                        {q.followUp ? '追问 ' + q.followUp : '主问题 ' + q.main}
                        {!q.answered && <CircleDashed aria-hidden className="size-3.5" />}
                      </button>
                    ))}
                </div>
              ))}
          </nav>
        </div>
        <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div className="grid min-w-0 gap-3">
            <TranscriptView question={question} speech={speech} span={span} finding={finding} />
            {skills.length > 0 && (
              <p className="text-caption text-muted-foreground flex flex-wrap items-center gap-2 px-2">
                <Tag aria-hidden className="size-3.5" />
                相关技能
                {skills.map((s) => (
                  <span key={s} className="bg-muted rounded-full px-2 py-0.5">
                    {s}
                  </span>
                ))}
              </p>
            )}
          </div>
          <Card aria-label="本题评价" className="grid min-w-0 gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-title flex items-center gap-2 font-semibold">
                <MessageSquareText aria-hidden className="text-muted-foreground size-5" />
                本题评价
              </h3>
              <span className="text-caption text-muted-foreground">{questionName(question)}</span>
            </div>
            <div key={question.id} className="grid gap-3">
              {visible.map((f) => (
                <FindingCard
                  key={f.id}
                  entry={f}
                  selected={f.id === finding?.id}
                  index={index}
                  onLocate={(i) => select('f-' + f.id + (i ? '/' + i : ''))}
                />
              ))}
              {!visible.length && (
                <p className="text-meta text-muted-foreground">
                  {question.answered ? '本题没有保留的评价。' : '这道题未作答，复盘跳过了评价。'}
                </p>
              )}
              {withdrawn.length > 0 && (
                <details className="group">
                  <summary className="text-meta text-muted-foreground flex cursor-pointer list-none items-center gap-2">
                    已撤回 {withdrawn.length} 条评价
                    <ChevronDown aria-hidden className="size-4 group-open:rotate-180" />
                  </summary>
                  <div className="mt-2 grid gap-2">
                    {withdrawn.map((f) => (
                      <FindingCard
                        key={f.id}
                        entry={f}
                        selected={false}
                        index={0}
                        onLocate={() => {}}
                      />
                    ))}
                  </div>
                </details>
              )}
            </div>
          </Card>
        </div>
      </section>
    </>
  );
}
