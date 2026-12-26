'use client';

import { Check, ChevronDown } from 'lucide-react';
import { useActionState, useId, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import type { PresentedQuestion } from './question-presentation';
import type { PracticeAttempt, PracticeSubmission } from '@/lib/classroom';
import { Button } from '../ui/button';

type Result = { error?: string; saved?: boolean };
export function CoursePractice({
  question,
  itemIndex,
  attempts,
  submit,
  linked,
}: {
  question: PresentedQuestion;
  itemIndex: number;
  attempts: PracticeAttempt[];
  linked?: 'recall' | 'variant';
  submit: (input: PracticeSubmission) => Promise<Result>;
}) {
  const id = useId();
  const [latest, ...earlier] = attempts;
  const previousAttemptId = latest?.retrySuggested ? latest.attemptId : undefined;
  const [draft, setDraft] = useState(latest?.retrySuggested ? latest.response : '');
  const retry = useRef<PracticeSubmission | null>(null);
  const [result, action, pending] = useActionState(async () => {
    const response = draft.trim();
    const input =
      retry.current?.response === response && retry.current.previousAttemptId === previousAttemptId
        ? retry.current
        : { attemptId: crypto.randomUUID(), itemIndex, previousAttemptId, response };
    retry.current = input;
    try {
      const saved = await submit(input);
      if (saved.saved) {
        retry.current = null;
      }
      return saved;
    } catch {
      return { error: '未能确认保存，可以再次提交。' };
    }
  }, {} as Result);
  return (
    <section className="border-border-subtle grid gap-3 border-t pt-4">
      <form action={action} className="grid gap-3">
        <fieldset data-lesson-exercise={linked ?? ''} disabled={pending} className="grid gap-2">
          <legend className="text-body mb-2 font-medium">
            {!linked && itemIndex + 1 + '. '}
            {question.prompt}
          </legend>
          {question.kind === 'single_choice' ? (
            question.options.map((option) => (
              <label
                key={option}
                className="border-border has-checked:border-primary has-checked:bg-primary-soft text-body flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2"
              >
                <input
                  type="radio"
                  name={id}
                  value={option}
                  checked={draft === option}
                  onChange={() => setDraft(option)}
                  className="accent-primary mt-1"
                />
                {option}
              </label>
            ))
          ) : (
            <>
              <label className="sr-only" htmlFor={id}>
                第 {itemIndex + 1} 题回答
              </label>
              <textarea
                id={id}
                value={draft}
                rows={3}
                maxLength={4000}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="写下你的答案和判断依据…"
                className="border-input bg-background text-body w-full resize-y rounded-lg border px-3 py-2"
              />
            </>
          )}
        </fieldset>
        <Button
          size="sm"
          type="submit"
          className="justify-self-start"
          disabled={pending || !draft.trim() || draft.trim() === latest?.response}
        >
          {pending
            ? linked === 'recall'
              ? '正在保存…'
              : '正在看你的回答…'
            : latest?.retrySuggested
              ? '再试一次'
              : latest
                ? '再次提交'
                : linked === 'recall'
                  ? '提交自测'
                  : '提交练习'}
        </Button>
      </form>
      {result.error && (
        <p className="text-meta text-error-foreground" role="alert">
          {result.error}
        </p>
      )}
      {latest && (
        <div role="status">
          <AttemptView attempt={latest} />
        </div>
      )}
      {earlier.length > 0 && (
        <details className="group">
          <summary className="text-meta text-primary-soft-foreground flex w-fit cursor-pointer list-none items-center gap-1">
            之前的作答（{earlier.length}）
            <ChevronDown aria-hidden className="size-4 group-open:rotate-180" />
          </summary>
          <div className="mt-2 grid gap-2">
            {earlier.map((attempt) => (
              <AttemptView key={attempt.attemptId} attempt={attempt} />
            ))}
          </div>
        </details>
      )}
      {linked === 'recall' ? null : question.solution ? (
        <section
          id={'practice-answer-' + (itemIndex + 1)}
          className="text-meta grid scroll-mt-4 gap-2"
        >
          <h3 className="font-medium">参考答案与解析</h3>
          <p className="whitespace-pre-line">{question.solution.answer}</p>
          <p className="text-muted-foreground whitespace-pre-line">
            {question.solution.explanation}
          </p>
        </section>
      ) : (
        <Link
          className="text-meta text-primary-soft-foreground w-fit py-1 font-medium underline underline-offset-2"
          href={
            '?step=practice&answer=' +
            (linked === 'variant' ? 'show-variant' : itemIndex + 1) +
            '#practice-answer-' +
            (itemIndex + 1)
          }
          prefetch={false}
        >
          查看参考答案与解析
        </Link>
      )}
    </section>
  );
}
function AttemptView({ attempt }: { attempt: PracticeAttempt }) {
  return (
    <div className="bg-muted rounded-item grid gap-2 p-4">
      <p className="text-caption text-muted-foreground">我的作答</p>
      <p className="text-body wrap-anywhere whitespace-pre-line">{attempt.response}</p>
      <p className="text-meta font-semibold">
        {attempt.retrySuggested
          ? '给你一个提示'
          : attempt.isCorrect === null
            ? '练习反馈'
            : attempt.isCorrect
              ? '选择正确'
              : '再看看这个条件'}
      </p>
      <p className="text-body wrap-anywhere whitespace-pre-line">{attempt.feedback}</p>
    </div>
  );
}
export function CompleteCourse({
  completed,
  submit,
  next,
  practice,
  prioritizePractice,
}: {
  completed: boolean;
  submit: () => Promise<Result>;
  next?: ReactNode;
  practice?: ReactNode;
  prioritizePractice?: boolean;
}) {
  const [state, action, pending] = useActionState(async () => {
    try {
      return await submit();
    } catch {
      return { error: '未能确认完成状态，请重试。' };
    }
  }, {} as Result);
  const finished = completed || state.saved;
  return (
    <div className="border-border-subtle grid justify-items-start gap-3 border-t pt-4">
      <div className="flex flex-wrap items-center gap-2">
        {prioritizePractice && practice}
        <form action={action} className="grid justify-items-start gap-2">
          {finished ? (
            <p role="status" className="text-meta flex items-center gap-1.5 font-medium">
              <Check aria-hidden className="text-primary size-4" />
              已完成本课
            </p>
          ) : (
            <Button
              type="submit"
              size="sm"
              variant={prioritizePractice ? 'secondary' : 'primary'}
              disabled={pending}
            >
              <Check aria-hidden />
              {pending ? '正在保存…' : '完成学习'}
            </Button>
          )}
          {state.error && !finished && (
            <p role="alert" className="text-meta text-error-foreground">
              {state.error}
            </p>
          )}
        </form>
        {!prioritizePractice && practice}
      </div>
      {finished && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {next}
            <Button asChild variant="ghost" size="sm">
              <Link href="/learning">回学习空间</Link>
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
