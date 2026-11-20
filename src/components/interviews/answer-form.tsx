'use client';
import { useActionState, useEffect, useRef, useState } from 'react';
import { answerLimit } from '@/lib/interviews';
import { Button } from '../ui/button';
import { SubmitButton } from '../common/submit-button';

export function AnswerForm({
  action,
  draftKey,
}: {
  action: (previous: string, form: FormData) => Promise<string>;
  draftKey: string;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const [error, submit, pending] = useActionState(async (previous: string, form: FormData) => {
    const result = await action(previous, form);
    if (!result) {
      try {
        sessionStorage.removeItem(draftKey);
      } catch {
        /* Storage can be disabled. */
      }
    }
    return result;
  }, '');
  useEffect(() => {
    try {
      const draft = sessionStorage.getItem(draftKey);
      if (input.current && !input.current.value && draft) input.current.value = draft;
    } catch {
      /* Submitting still works without browser storage. */
    }
  }, [draftKey]);
  return (
    <form action={submit} onReset={(e) => e.preventDefault()} className="grid gap-3">
      <label htmlFor="answer" className="text-body font-semibold">
        你的回答
      </label>
      <textarea
        ref={input}
        name="answer"
        id="answer"
        required
        maxLength={answerLimit}
        rows={5}
        readOnly={pending}
        onChange={(e) => {
          try {
            sessionStorage.setItem(draftKey, e.target.value);
          } catch {
            /* Storage is optional. */
          }
        }}
        className="border-input bg-background text-body w-full resize-y rounded-lg border p-3 leading-relaxed"
        placeholder="写下你的思路…"
      />
      {error && (
        <p role="alert" className="text-meta text-error-foreground">
          {error}
        </p>
      )}
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? '正在保存…' : '提交回答'}
        </Button>
      </div>
    </form>
  );
}

export function EndControl({
  action,
  hasAnswers,
}: {
  action: () => Promise<void>;
  hasAnswers: boolean;
}) {
  const [confirm, setConfirm] = useState(false);
  if (!confirm)
    return (
      <Button variant="ghost" size="sm" onClick={() => setConfirm(true)}>
        结束面试
      </Button>
    );
  return (
    <div className="grid gap-2">
      <p className="text-meta text-muted-foreground">
        {hasAnswers
          ? '结束后会保存已提交的回答，并将本场加入复盘队列。'
          : '这场面试还没有提交回答。现在结束会记为未作答。'}
      </p>
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" onClick={() => setConfirm(false)}>
          继续面试
        </Button>
        <form action={action}>
          <SubmitButton variant="soft" size="sm" pendingLabel="正在结束…">
            确认结束
          </SubmitButton>
        </form>
      </div>
    </div>
  );
}
