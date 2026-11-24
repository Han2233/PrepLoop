'use client';

import { MessageCircle, Send } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  classroomCitationNumbers,
  chatEvent,
  type ChatEvent,
  type ClassroomMessage,
  type CourseTarget,
} from '@/lib/classroom';
import { lessonPath } from '@/lib/lesson';
import { sendsOnEnter } from '@/lib/enter-to-send';
import { isPersonalKeyErrorCode, personalKeyErrorMessage } from '@/lib/deepseek-key';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { useStage } from './stage-context';

async function consumeReply(response: Response, receive: (event: ChatEvent) => void) {
  if (!response.ok) {
    const code: unknown = (await response.json().catch(() => null))?.code;
    throw new Error(isPersonalKeyErrorCode(code) ? code : 'unavailable');
  }
  if (!response.body) throw new Error('unavailable');
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '',
    saved = false;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += chunk.value;
      const frames = buffer.split('\n');
      buffer = frames.pop() ?? '';
      for (const frame of frames) {
        const event = chatEvent.parse(JSON.parse(frame));
        receive(event);
        saved ||= event.kind === 'saved';
      }
    }
    if (!saved || buffer) throw new Error('incomplete');
  } finally {
    reader.releaseLock();
  }
}

export function ClassroomChat({
  target,
  stepId,
  initial,
  sources,
  hintFor,
}: {
  target: CourseTarget;
  stepId: string;
  initial: ClassroomMessage[];
  sources: { passageId: string; number: number }[];
  hintFor?: string;
}) {
  const router = useRouter();
  const stage = useStage();
  const [local, setLocal] = useState<ClassroomMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [streaming, setStreaming] = useState<string | null>(null);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  const retry = useRef<{ question: string; turnId: string } | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const stored = new Set(initial.map((m) => m.turnId));
  const history = [...initial, ...local.filter((m) => !stored.has(m.turnId))];

  async function send(question: string, intent?: 'hint') {
    if (!question || request.current) return;
    // Asking pauses the narration; continuing afterwards is the learner's choice.
    stage?.ask();
    // The widget's own one-line report of what it shows, so the tutor can refer to it (O1-25).
    const widgetState = stage?.widgetSummary() ?? undefined;
    const turnId =
      retry.current?.question === question ? retry.current.turnId : crypto.randomUUID();
    retry.current = { question, turnId };
    const control = new AbortController();
    request.current = control;
    setStreaming('');
    setError('');
    try {
      const response = await fetch(
        '/api' + lessonPath(target.projectId, target.lessonId) + '/chat',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ stepId, turnId, question, intent, widgetState }),
          signal: control.signal,
        },
      );
      await consumeReply(response, (event) => {
        if (event.kind === 'delta') {
          setStreaming((text) => (text ?? '') + event.text);
          return;
        }
        setLocal((old) => [
          ...old.filter((m) => m.turnId !== turnId),
          { turnId, stepId, role: 'user', content: question, citedPassageIds: [] },
          {
            turnId,
            stepId,
            role: 'assistant',
            content: event.text,
            citedPassageIds: event.citedPassageIds,
          },
        ]);
      });
      if (question === draft.trim()) setDraft('');
      retry.current = null;
      router.refresh();
    } catch (cause) {
      if (!control.signal.aborted) {
        const code = cause instanceof Error ? cause.message : null;
        setError(personalKeyErrorMessage(code) ?? '这次答疑未能确认保存，可以重新发送。');
      }
    } finally {
      request.current = null;
      setStreaming(null);
    }
  }

  return (
    <Card id="classroom" className="grid scroll-mt-4 gap-4">
      <h2 className="text-title flex items-center gap-2 font-semibold">
        <MessageCircle aria-hidden className="text-primary-soft-foreground size-5" />
        课堂问答
      </h2>
      {history.length > 0 && (
        <ol aria-label="问答记录" className="grid gap-3">
          {history.map((m) => (
            <li
              key={m.turnId + m.role}
              className={
                m.role === 'user' ? 'bg-muted rounded-item grid gap-1 p-3' : 'grid gap-1 px-3 pb-2'
              }
            >
              {m.role === 'user' ? (
                <span className="sr-only">你的消息</span>
              ) : (
                <p className="text-caption text-muted-foreground">课堂助教</p>
              )}
              <p className="text-body leading-relaxed wrap-anywhere whitespace-pre-line">
                {m.content}
              </p>
              {m.role === 'assistant' && <MessageSources message={m} sources={sources} />}
            </li>
          ))}
        </ol>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void send(draft.trim());
        }}
        className="grid gap-2"
      >
        <label htmlFor="classroom-question" className="text-meta font-medium">
          问问这一课
        </label>
        <textarea
          id="classroom-question"
          rows={2}
          maxLength={1600}
          disabled={streaming !== null}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            const { key, shiftKey, keyCode, nativeEvent } = e;
            if (!sendsOnEnter({ key, shiftKey, keyCode, isComposing: nativeEvent.isComposing }))
              return;
            e.preventDefault();
            if (streaming === null && draft.trim()) e.currentTarget.form?.requestSubmit();
          }}
          aria-describedby="classroom-question-keys"
          placeholder="哪个步骤还想再听一个例子？"
          className="border-input bg-background text-body w-full resize-y rounded-lg border px-3 py-2"
        />
        <div className="flex flex-wrap items-center gap-2">
          {hintFor && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={streaming !== null}
              onClick={() =>
                void send(
                  '我卡在这道题：' + hintFor + ' 请给我一条线索，让我自己试一下，先别揭晓答案。',
                  'hint',
                )
              }
            >
              给我一点提示
            </Button>
          )}
          <span
            id="classroom-question-keys"
            className="text-caption text-subtle-foreground ml-auto"
          >
            Enter 发送，Shift + Enter 换行
          </span>
          <Button type="submit" size="sm" disabled={streaming !== null || !draft.trim()}>
            <Send aria-hidden />
            {streaming !== null ? '正在回答…' : '发送问题'}
          </Button>
        </div>
      </form>
      {streaming !== null && (
        <div className="bg-muted rounded-item grid gap-1 p-3">
          <p role="status" className="text-caption text-muted-foreground">
            助教正在回答
          </p>
          <p className="text-body wrap-anywhere whitespace-pre-line">{streaming}</p>
        </div>
      )}
      {error && (
        <p role="alert" className="text-meta text-error-foreground">
          {error}
        </p>
      )}
    </Card>
  );
}

function MessageSources({
  message,
  sources,
}: {
  message: ClassroomMessage;
  sources: { passageId: string; number: number }[];
}) {
  const numbers = new Set(classroomCitationNumbers(message.content));
  const used = sources.filter(
    (s) => message.citedPassageIds.includes(s.passageId) || numbers.has(String(s.number)),
  );
  if (!used.length) return null;
  return (
    <div className="text-caption text-primary-soft-foreground flex flex-wrap gap-3">
      {used.map((s) => (
        <a key={s.passageId} href={'#source-' + s.number} className="underline underline-offset-2">
          查看资料 {s.number}
        </a>
      ))}
    </div>
  );
}
