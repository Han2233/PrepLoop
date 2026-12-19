'use client';

import { BookOpen } from 'lucide-react';
import { useActionState } from 'react';
import { z } from 'zod';
import { lessonPath, type LessonSource } from '@/lib/lesson';
import { Button } from '../ui/button';

export function StartLesson({
  projectId,
  source,
  label = '开始短课',
  primary = false,
}: {
  projectId: string;
  source: LessonSource;
  label?: string;
  primary?: boolean;
}) {
  const [error, submit, pending] = useActionState(async () => {
    try {
      const res = await fetch('/api/projects/' + projectId + '/lessons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(source),
      });
      if (!res.ok)
        return res.status === 404 ? '这条学习建议已不可用。' : '短课暂时无法打开，请重试。';
      const { lessonId } = z.object({ lessonId: z.uuid() }).parse(await res.json());
      window.location.assign(lessonPath(projectId, lessonId));
      return '';
    } catch {
      return '连接失败，请重试。';
    }
  }, '');
  return (
    <form action={submit} className="grid justify-items-start gap-1">
      <Button
        type="submit"
        size={primary ? 'lg' : 'sm'}
        variant={primary ? 'primary' : 'soft'}
        disabled={pending}
      >
        <BookOpen aria-hidden />
        {pending ? '正在打开…' : label}
      </Button>
      {error && (
        <p role="alert" className="text-caption text-error-foreground">
          {error}
        </p>
      )}
    </form>
  );
}
