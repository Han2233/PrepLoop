'use client';

import { useActionState } from 'react';
import { Button } from '../ui/button';

export type PracticeGrowthStatus = {
  status: 'idle' | 'pending' | 'failed' | 'ready';
  added: number;
};

export function PracticeGrowthControl({
  growth,
  action,
  hasRecentTopics = false,
}: {
  growth: PracticeGrowthStatus;
  hasRecentTopics?: boolean;
  action: () => Promise<{ error?: string }>;
}) {
  const [state, submit, sending] = useActionState(action, {});
  const pending = sending || growth.status === 'pending';
  const showOnlyForScreenReaders = hasRecentTopics && !pending && growth.status === 'ready';
  return (
    <form action={submit} className="flex flex-wrap items-center gap-2 px-1">
      <Button type="submit" size="sm" variant="soft" disabled={pending}>
        {pending ? '正在补题…' : growth.status === 'failed' ? '重试补题' : '补充新题'}
      </Button>
      {state.error ? (
        <p role="alert" className="text-caption text-error-foreground">
          {state.error}
        </p>
      ) : (
        <p
          role="status"
          className={showOnlyForScreenReaders ? 'sr-only' : 'text-caption text-muted-foreground'}
        >
          {growth.status === 'failed' && !sending
            ? '补题失败，可以重试'
            : !pending && growth.status === 'ready'
              ? growth.added > 0
                ? '已新增 ' + growth.added + ' 题'
                : '本次暂无新题'
              : '每批最多 6 题'}
        </p>
      )}
    </form>
  );
}
