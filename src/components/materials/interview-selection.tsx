'use client';

import { useActionState } from 'react';
import { Play } from 'lucide-react';
import type { MaterialFormState } from '@/lib/personal-materials';
import { Button } from '../ui/button';

export function InterviewSelection({
  questions,
  limit,
  action,
}: {
  questions: { id: string; text: string }[];
  limit: number;
  action: (state: MaterialFormState, form: FormData) => Promise<MaterialFormState>;
}) {
  const [state, submit, pending] = useActionState(action, {});
  return (
    <form action={submit} className="grid gap-3">
      <fieldset disabled={pending} className="grid gap-2">
        <legend className="text-meta text-muted-foreground">
          勾选想练的题，按下面的原文顺序提问。
          {questions.length > limit && ' 每场最多 ' + limit + ' 道。'}
        </legend>
        <ol className="divide-border-subtle grid divide-y">
          {questions.map((question, index) => (
            <li key={question.id}>
              <label className="text-body flex cursor-pointer items-start gap-3 px-1 py-3">
                <input
                  type="checkbox"
                  name="question"
                  value={question.id}
                  defaultChecked={index < limit}
                  className="accent-primary mt-1 size-4 shrink-0"
                />
                <span aria-hidden className="text-muted-foreground min-w-5 tabular-nums">
                  {index + 1}.
                </span>
                <span className="min-w-0 wrap-anywhere whitespace-pre-wrap">{question.text}</span>
              </label>
            </li>
          ))}
        </ol>
      </fieldset>
      {state.error && (
        <p role="alert" className="text-error-foreground text-meta">
          {state.error}
        </p>
      )}
      <Button type="submit" disabled={pending} className="w-fit">
        <Play aria-hidden />
        {pending ? '正在开场…' : '按面经开始模拟'}
      </Button>
    </form>
  );
}
