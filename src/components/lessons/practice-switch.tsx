'use client';

import { useActionState } from 'react';
import { Button } from '../ui/button';
import { cn } from '@/lib/utils';

type Result = { error?: string };

export function PracticeSwitch({
  enabled,
  action,
}: {
  enabled: boolean;
  action: (previous: Result, form: FormData) => Promise<Result>;
}) {
  const [state, submit, pending] = useActionState(action, {});
  return (
    <form action={submit} className="grid justify-items-start gap-1">
      <input type="hidden" name="practice" value={enabled ? 'off' : 'on'} />
      <Button
        type="submit"
        size="sm"
        variant="secondary"
        role="switch"
        aria-checked={enabled}
        aria-label="课堂练习"
        title="记住选择，应用于所有短课"
        disabled={pending}
      >
        课堂练习
        <span
          aria-hidden
          className={cn(
            'inline-flex h-4 w-7 items-center rounded-full px-0.5',
            enabled ? 'bg-primary justify-end' : 'bg-muted-foreground justify-start',
          )}
        >
          <span className="bg-primary-foreground block size-3 rounded-full" />
        </span>
      </Button>
      {state.error && (
        <p role="alert" className="text-meta text-error-foreground">
          {state.error}
        </p>
      )}
    </form>
  );
}
