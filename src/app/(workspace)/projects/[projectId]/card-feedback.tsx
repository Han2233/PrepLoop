'use client';

import { useActionState } from 'react';
import { Button } from '@/components/ui/button';
import { reportCard } from './section-actions';

export function CardFeedback({ id, version }: { id: string; version: number }) {
  const [message, submit, pending] = useActionState(reportCard.bind(null, id, version), '');
  return (
    <form
      action={submit}
      className="mt-3 flex flex-wrap items-center gap-2"
      aria-label="反馈公共题卡"
    >
      <span>反馈公共题卡</span>
      {Object.entries({ 'off-topic': '太偏', duplicate: '重复', answer: '答案存疑' }).map(
        ([key, label]) => (
          <Button
            key={key}
            type="submit"
            disabled={pending}
            name="category"
            value={key}
            variant="secondary"
            size="sm"
          >
            {label}
          </Button>
        ),
      )}
      <span role="status">{pending ? '提交中…' : message}</span>
    </form>
  );
}
