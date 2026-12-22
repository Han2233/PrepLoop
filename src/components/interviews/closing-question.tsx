'use client';

import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { MessageCircle } from 'lucide-react';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import type { ClosingExchange } from '../../lib/interview-closing';

function ClosingActions({ canAsk }: { canAsk: boolean }) {
  const { pending } = useFormStatus();
  return (
    <div className="flex flex-wrap gap-2">
      <Button type="submit" name="intent" value="ask" size="sm" disabled={pending || !canAsk}>
        {pending ? '正在回应…' : '提问'}
      </Button>
      <Button type="submit" name="intent" value="skip" size="sm" variant="ghost" disabled={pending}>
        跳过
      </Button>
    </div>
  );
}

export function ClosingQuestion({
  exchange,
  save,
}: {
  exchange: ClosingExchange | null;
  save: (previous: string, form: FormData) => Promise<string>;
}) {
  const [error, action] = useActionState(save, '');
  const [question, setQuestion] = useState('');
  if (exchange?.kind === 'skipped') return null;
  return (
    <Card className="grid gap-3" aria-label="候选人反问">
      <h2 className="text-title flex items-center gap-2 font-semibold">
        <MessageCircle aria-hidden className="text-primary size-5" />
        {exchange ? '本场反问' : '关于这份工作，你还有什么想了解的？'}
      </h2>
      {exchange ? (
        <div className="text-body grid gap-2 wrap-anywhere">
          <p className="font-semibold whitespace-pre-wrap">{exchange.question}</p>
          {exchange.jdQuote && (
            <blockquote className="border-border-subtle border-s-2 ps-3">
              <p>{exchange.jdQuote}</p>
              <footer className="text-meta text-muted-foreground">本场使用的岗位描述</footer>
            </blockquote>
          )}
          <p className="text-muted-foreground">{exchange.reply}</p>
        </div>
      ) : (
        <form action={action} className="grid gap-3">
          <textarea
            aria-label="想问面试官的问题"
            name="question"
            rows={2}
            maxLength={500}
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="想问面试官的问题"
            className="border-input bg-background focus-visible:ring-ring text-body w-full rounded-md border p-3 focus-visible:ring-2 focus-visible:outline-none"
          />
          {error && (
            <p role="alert" className="text-meta text-error-foreground">
              {error}
            </p>
          )}
          <ClosingActions canAsk={question.trim().length > 0} />
        </form>
      )}
    </Card>
  );
}
