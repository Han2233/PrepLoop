'use client';

import { useActionState } from 'react';
import type { ProjectFormState } from '@/lib/project-documents';
import { Button } from '../ui/button';

export function PreparationButton({
  action,
  label,
}: {
  action: (state: ProjectFormState) => Promise<ProjectFormState>;
  label: string;
}) {
  const [state, submit, pending] = useActionState(action, {});
  return (
    <form action={submit} className="grid justify-items-start gap-1">
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? '正在提交…' : label}
      </Button>
      {state.errors?.form && (
        <p role="alert" className="text-meta text-error-foreground">
          {state.errors.form}
        </p>
      )}
    </form>
  );
}
