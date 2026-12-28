'use client';

import { BookOpen } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useActionState } from 'react';
import { z } from 'zod';
import { lessonPath, type LessonSource } from '@/lib/lesson';
import { beginLessonTiming } from './lesson-metrics';
import { Button } from '../ui/button';

export function StartLesson({
  projectId,
  source,
  label = '开始短课',
  primary = false,
  hasPublic = false,
}: {
  projectId: string;
  source: LessonSource;
  label?: string;
  primary?: boolean;
  hasPublic?: boolean;
}) {
  const router = useRouter();
  const [error, submit, pending] = useActionState(async (_: string, form: FormData) => {
    const standard = hasPublic && form.get('delivery') === 'public';
    const start = Date.now();
    try {
      const res = await fetch(
        '/api/projects/' + projectId + '/lessons' + (standard ? '?delivery=public' : ''),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(source),
        },
      );
      if (standard && !res.ok) return '通用课已更新，请刷新页面。';
      if (!res.ok)
        return res.status === 404 ? '这条学习建议已不可用。' : '短课暂时无法打开，请重试。';
      const { lessonId } = z.object({ lessonId: z.uuid() }).parse(await res.json());
      beginLessonTiming(lessonId, start, standard ? 'public' : 'open');
      router.push(lessonPath(projectId, lessonId), { scroll: false });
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
      {hasPublic && (
        <Button
          type="submit"
          size="sm"
          variant="ghost"
          name="delivery"
          value="public"
          disabled={pending}
        >
          <BookOpen aria-hidden />
          直接看已审通用课
        </Button>
      )}
      {error && (
        <p role="alert" className="text-caption text-error-foreground">
          {error}
        </p>
      )}
    </form>
  );
}
