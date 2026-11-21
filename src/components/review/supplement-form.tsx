'use client';
import { useActionState, useId, useRef, useState } from 'react';
import { ChevronDown, NotebookPen } from 'lucide-react';
import { supplementLabels, type SupplementKind } from '@/lib/fact-supplement';
import { SubmitButton } from '../common/submit-button';

export function SupplementForm({
  kind,
  action,
}: {
  kind: SupplementKind;
  action: (previous: string, form: FormData) => Promise<string>;
}) {
  const [draft, setDraft] = useState('');
  const details = useRef<HTMLDetailsElement>(null);
  const [error, submit, pending] = useActionState(async (previous: string, form: FormData) => {
    const message = await action(previous, form);
    if (!message) {
      setDraft('');
      if (details.current) details.current.open = false;
    }
    return message;
  }, '');
  const id = useId();
  return (
    <details ref={details} className="group">
      <summary className="text-meta text-primary-soft-foreground flex w-fit cursor-pointer list-none items-center gap-2 font-medium">
        <NotebookPen className="size-4" aria-hidden />
        {supplementLabels[kind]}
        <ChevronDown className="size-4 group-open:rotate-180" aria-hidden />
      </summary>
      <form action={submit} className="mt-3 grid gap-2">
        <label htmlFor={id} className="text-meta font-medium">
          {kind === 'experience' ? '你在项目里具体做了什么？' : '当时的回答需要补充什么背景？'}
        </label>
        <textarea
          id={id}
          name="text"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          readOnly={pending}
          required
          maxLength={2000}
          rows={4}
          aria-describedby={id + '-hint'}
          className="bg-background border-input rounded-item text-body w-full border p-3"
        />
        <p id={id + '-hint'} className="text-caption text-muted-foreground">
          保存后会以「用户事后补充」为来源，重新分析这条反馈。
        </p>
        {error && (
          <p role="alert" className="text-meta text-error-foreground">
            {error}
          </p>
        )}
        <SubmitButton className="justify-self-start" size="sm" pendingLabel="正在保存…">
          保存并重新分析
        </SubmitButton>
      </form>
    </details>
  );
}
