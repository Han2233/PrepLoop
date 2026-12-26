'use client';

import { useActionState, useId, useRef, useState } from 'react';
import Link from 'next/link';
import type { PracticeAttempt } from '@/lib/classroom';
import type { StepAnswerResult } from '@/lib/lesson';
import type { PresentedQuestion } from './question-presentation';
import { Button } from '../ui/button';

export function StepQuestion({
  question,
  initial,
  attempts = [],
  revealed,
  revealHref,
  action,
}: {
  question: PresentedQuestion;
  initial?: string;
  attempts?: PracticeAttempt[];
  revealed?: boolean;
  revealHref?: string;
  action: (state: StepAnswerResult, form: FormData) => Promise<StepAnswerResult>;
}) {
  const [latest, ...earlier] = attempts;
  const previousAttemptId = latest?.retrySuggested ? latest.attemptId : undefined;
  const pendingRequest = useRef<{
    response: string;
    previousAttemptId?: string;
    id: string;
  } | null>(null);
  const [result, submit, pending] = useActionState(
    async (state: StepAnswerResult, form: FormData) => {
      const response = String(form.get('answer') ?? '').trim();
      let request = pendingRequest.current;
      if (
        !request ||
        request.response !== response ||
        request.previousAttemptId !== previousAttemptId
      ) {
        request = { response, previousAttemptId, id: crypto.randomUUID() };
        pendingRequest.current = request;
      }
      form.set('attemptId', request.id);
      if (previousAttemptId) form.set('previousAttemptId', previousAttemptId);
      try {
        const saved = await action(state, form);
        if (saved.saved !== undefined) pendingRequest.current = null;
        return saved;
      } catch {
        return { error: '未能确认保存，请再试一次。' };
      }
    },
    {},
  );
  const saved = result.saved ?? initial;
  const [draft, setDraft] = useState(initial ?? '');
  const id = useId();
  const answerMatches = saved !== undefined && draft.trim() === saved;
  return (
    <section aria-label="随堂题" className="grid gap-3">
      <form action={submit} className="grid gap-3">
        <fieldset data-lesson-exercise="" disabled={pending} className="grid min-w-0 gap-2">
          <legend className="text-body mb-2 leading-relaxed font-medium wrap-anywhere whitespace-pre-line">
            {question.prompt}
          </legend>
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
        <div className="flex flex-wrap items-center gap-2">
          {(!answerMatches || latest?.retrySuggested) && (
            <Button type="submit" disabled={pending || !draft.trim() || answerMatches}>
              {pending ? '正在听你的回答…' : latest?.retrySuggested ? '再试一次' : '提交回答'}
            </Button>
          )}
          {revealHref && (
            <Button asChild variant="ghost">
              <Link href={revealHref} prefetch={false}>
                直接看讲解
              </Link>
            </Button>
          )}
        </div>
        {result.error && (
          <p role="alert" className="text-meta text-error-foreground">
            {result.error}
          </p>
        )}
      </form>
      {latest && (
        <div role="status" className="bg-muted rounded-item grid gap-2 p-4">
          <p className="text-meta font-semibold">
            {latest.retrySuggested ? '给你一个提示' : '课堂反馈'}
          </p>
          <p className="text-body wrap-anywhere whitespace-pre-line">{latest.feedback}</p>
        </div>
      )}
      {earlier.length > 0 && (
        <details className="text-meta">
          <summary className="text-primary-soft-foreground w-fit cursor-pointer">
            之前的作答（{earlier.length}）
          </summary>
          {earlier.map((attempt) => (
            <div key={attempt.attemptId} className="mt-2 grid gap-1">
              <p>你的回答：{attempt.response}</p>
              <p>{attempt.feedback}</p>
            </div>
          ))}
        </details>
      )}
      {question.solution && (revealed || answerMatches || attempts.length > 0) && (
        <div
          id="lesson-answer"
          role="status"
          className="bg-muted rounded-item grid scroll-mt-4 gap-2 p-4"
        >
          <p className="text-meta font-semibold">
            {!answerMatches
              ? '参考答案'
              : question.kind === 'short_answer'
                ? '回答已保存 · 对照参考答案'
                : saved === question.solution.answer
                  ? '回答已保存 · 选择正确'
                  : '回答已保存 · 再看看这个条件'}
          </p>
          <p className="text-body whitespace-pre-line">{question.solution.answer}</p>
          <p className="text-meta text-muted-foreground whitespace-pre-line">
            {question.solution.explanation}
          </p>
        </div>
      )}
    </section>
  );
}
