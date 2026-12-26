'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { z } from 'zod';
import type { LinkedPracticeTarget } from '@/lib/classroom';
import { Button } from '../ui/button';

export function PrepareVariant({
  target,
  retry,
}: {
  target: LinkedPracticeTarget;
  retry: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const router = useRouter();
  async function prepare() {
    setPending(true);
    setMessage('');
    try {
      const res = await fetch(
        '/api/projects/' + target.projectId + '/lessons/' + target.lessonId + '/variant',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ digest: target.digest }),
        },
      );
      if (!res.ok) setMessage(z.object({ error: z.string() }).parse(await res.json()).error);
      router.refresh();
    } catch {
      setMessage('还没收到出题结果，请刷新本页查看。');
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="grid justify-items-start gap-2">
      <Button size="sm" variant="secondary" type="button" disabled={pending} onClick={prepare}>
        {pending ? '正在出题并核对答案…' : retry ? '重新出一道变式题' : '生成一道变式题'}
      </Button>
      <p className="text-caption text-muted-foreground">使用个人模型额度，可先答原题。</p>
      {message && (
        <p role="alert" className="text-meta text-error-foreground">
          {message}
        </p>
      )}
    </div>
  );
}
