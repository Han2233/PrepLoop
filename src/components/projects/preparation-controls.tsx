'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useEffect } from 'react';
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

export function RefreshPreparation() {
  const router = useRouter();
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') router.refresh();
    };
    const timer = window.setInterval(refresh, 2500);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [router]);
  return null;
}
