'use client';

import { useActionState } from 'react';
import { Button } from '../ui/button';
import { cn } from '@/lib/utils';

type Result = { error?: string };

export function PracticeSwitch({
  enabled,
  action,
  local,
}: {
  enabled: boolean;
  local?: 'lesson' | 'account' | 'unspecified';
  action: (previous: Result, form: FormData) => Promise<Result>;
}) {
  const [state, submit, pending] = useActionState(action, {});
  return (
    <form action={submit} className="flex flex-wrap items-center gap-1">
      <Button
        type="submit"
        name="practice"
        value={enabled ? 'off' : 'on'}
        size="sm"
        variant="secondary"
        role="switch"
        aria-checked={enabled}
        aria-label={local ? '本课练习' : '课堂练习'}
        title={local ? '仅对本课生效' : '记住选择，应用于所有短课'}
        disabled={pending}
      >
        {local ? '本课练习' : '课堂练习'}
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
      {local === 'lesson' && (
        <Button
          name="practice"
          value="inherit"
          type="submit"
          size="sm"
          variant="ghost"
          disabled={pending}
        >
          跟随账户
        </Button>
      )}
      {state.error && (
        <p role="alert" className="text-meta text-error-foreground">
          {state.error}
        </p>
      )}
    </form>
  );
}
