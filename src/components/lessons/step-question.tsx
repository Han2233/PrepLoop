'use client';

import { useActionState, useId, useState } from 'react';
import type { PracticeItem, StepAnswerResult } from '@/lib/lesson';
import { Button } from '../ui/button';

export function StepQuestion({
  question,
  initial,
  action,
}: {
  question: PracticeItem;
  initial?: string;
  action: (state: StepAnswerResult, form: FormData) => Promise<StepAnswerResult>;
}) {
  const [result, submit, pending] = useActionState(action, {});
  const saved = result.saved ?? initial;
  const [draft, setDraft] = useState(initial ?? '');
  const id = useId();
  const showFeedback = saved !== undefined && draft === saved;
  return (
    <section aria-label="随堂题" className="border-border-subtle grid gap-3 border-t pt-4">
      <h3 className="text-title font-semibold">随堂题</h3>
      <form action={submit} className="grid gap-3">
        <fieldset disabled={pending} className="grid min-w-0 gap-2">
          <legend className="text-body mb-2 font-medium">{question.prompt}</legend>
          {question.kind === 'single_choice' ? (
            question.options.map((option) => (
              <label
                key={option}
                className="border-border has-checked:border-primary has-checked:bg-primary-soft flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2"
              >
                <input
                  type="radio"
                  name="answer"
                  value={option}
                  checked={draft === option}
                  onChange={() => setDraft(option)}
                  className="accent-primary mt-1 shrink-0"
                />
                <span className="text-body">{option}</span>
              </label>
            ))
          ) : (
            <>
              <label className="sr-only" htmlFor={id}>
                你的回答
              </label>
              <textarea
                id={id}
                name="answer"
                maxLength={4000}
                rows={3}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="写下你的判断和依据…"
                className="border-input bg-background text-body w-full resize-y rounded-lg border px-3 py-2"
              />
            </>
          )}
        </fieldset>
        {!showFeedback && (
          <Button
            className="justify-self-start"
            type="submit"
            size="sm"
            disabled={pending || !draft.trim()}
          >
            {pending ? '正在保存…' : '提交回答'}
          </Button>
        )}
        {result.error && (
          <p role="alert" className="text-meta text-error-foreground">
            {result.error}
          </p>
        )}
      </form>
      {showFeedback && (
        <div role="status" className="bg-muted rounded-item grid gap-2 p-4">
          <p className="text-meta font-semibold">
            {question.kind === 'short_answer'
              ? '回答已保存 · 对照参考答案'
              : saved === question.answer
                ? '回答已保存 · 选择正确'
                : '回答已保存 · 再看看这个条件'}
          </p>
          <p className="text-body whitespace-pre-line">{question.answer}</p>
          <p className="text-meta text-muted-foreground whitespace-pre-line">
            {question.explanation}
          </p>
        </div>
      )}
    </section>
  );
}
