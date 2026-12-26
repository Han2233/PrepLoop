'use client';

import { useState, useEffect } from 'react';
import { Clock3 } from 'lucide-react';
import { z } from 'zod';
import { Button } from '../ui/button';
import { StartLesson } from './start-lesson';

export function PrepareNext({
  projectId,
  skillId,
  title,
  preparedId,
}: {
  projectId: string;
  skillId: string;
  title: string;
  preparedId?: string;
}) {
  const [id, setId] = useState(preparedId);
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<'active' | 'done' | 'opened'>('active');
  const [error, setError] = useState('');
  const source = { kind: 'skill' as const, skillId };
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    let timer: number;
    async function refresh() {
      try {
        const r = await fetch('/api/projects/' + projectId + '/lessons?preparation=' + id, {
          signal: controller.signal,
          cache: 'no-store',
        });
        if (r.ok) {
          const outcome = z
            .object({ status: z.string(), cancellable: z.boolean() })
            .parse(await r.json());
          if (controller.signal.aborted) return;
          if (outcome.status === 'succeeded') {
            setState('done');
            setError('');
            return;
          }
          if (outcome.status === 'cancelled' || outcome.status === 'failed') {
            setId(undefined);
            setError(outcome.status === 'failed' ? '备课未完成，可重新打开。' : '');
            return;
          }
          if (!outcome.cancellable) setState('opened');
        } else if (r.status === 404 || r.status === 401) {
          setId(undefined);
          return;
        }
      } catch {
        /* An interrupted poll does not cancel preparation. */
      }
      if (!controller.signal.aborted) timer = window.setTimeout(refresh, 10000);
    }
    void refresh();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [id, projectId]);
  async function update() {
    setPending(true);
    setError('');
    setState('active');
    try {
      const url = '/api/projects/' + projectId + '/lessons';
      const res = id
        ? await fetch(url + '?preparation=' + id, { method: 'DELETE' })
        : await fetch(url + '?delivery=prepare', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(source),
          });
      if (res.ok)
        setId(id ? undefined : z.object({ lessonId: z.uuid() }).parse(await res.json()).lessonId);
      else if (id && res.status === 404) setError('备课已结束或已打开，可直接看下一节。');
      else if (res.status === 409) setError('有一节课正在准备，或学习路线已更新。');
      else setError('操作失败，请稍后重试。');
    } catch {
      setError('无法连接，请重试。');
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="border-border-subtle mx-auto mt-4 flex w-full max-w-[1180px] flex-wrap items-center gap-3 border-t pt-4">
      <span className="text-meta text-muted-foreground">下一节</span>
      <span className="text-body font-medium">{title}</span>
      <StartLesson
        source={source}
        projectId={projectId}
        label={id && state === 'done' ? '下一节已备好，打开' : '打开下一节'}
      />
      {(!id || state === 'active') && (
        <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={update}>
          <Clock3 aria-hidden />
          {pending ? '处理中…' : id ? '取消提前备课' : '提前备课（会使用额度）'}
        </Button>
      )}
      {error && (
        <span role="status" className="text-meta text-muted-foreground">
          {error}
        </span>
      )}
    </div>
  );
}
