'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { RefreshWhilePending } from '@/components/common/refresh-while-pending';

export function PreparationWarmup({
  title,
  question,
  explanation,
  criteria,
  source,
  pending,
}: {
  title: string;
  question: string;
  explanation: string;
  criteria: string[];
  source: { url: string; title: string };
  pending: boolean;
}) {
  const [draft, setDraft] = useState('');
  const [finished, setFinished] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const practising = !finished && (!!draft.trim() || revealed);
  return (
    <section aria-labelledby="warmup-title" className="bg-primary-soft rounded-item grid gap-3 p-4">
      <h3 id="warmup-title" className="text-body font-semibold">
        先练一题 · {title}
      </h3>
      <p>{question}</p>
      <textarea
        aria-label="写下你的答案"
        placeholder="写下你的答案"
        rows={3}
        value={draft}
        onChange={(event) => {
          setFinished(false);
          setDraft(event.target.value);
        }}
        className="border-border bg-card text-body rounded-item min-w-0 border p-3"
      />
      <Button
        className="w-fit"
        variant="secondary"
        onClick={() => setRevealed(!revealed)}
        aria-controls="warmup-answer"
        aria-expanded={revealed}
      >
        {revealed ? '收起参考要点' : '核对参考要点'}
      </Button>
      <div id="warmup-answer" hidden={!revealed}>
        <p>{explanation}</p>
        <ul className="list-disc space-y-1 pt-2 pl-5">
          {criteria.map((criterion) => (
            <li key={criterion}>{criterion}</li>
          ))}
        </ul>
        <a
          className="text-primary mt-2 inline-block hover:underline"
          href={source.url}
          target="_blank"
          rel="noreferrer"
        >
          {source.title}
        </a>
      </div>
      {pending && practising && (
        <Button className="w-fit" variant="ghost" onClick={() => setFinished(true)}>
          继续查看准备路线
        </Button>
      )}
      {pending && !practising && <RefreshWhilePending />}
    </section>
  );
}
