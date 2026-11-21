'use client';
import { useActionState, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Keyboard, Mic } from 'lucide-react';
import type { ClipTarget } from '@/lib/answer-clips';
import { VoiceAnswer } from './voice-answer';
import { answerLimit } from '@/lib/interviews';
import { Button } from '../ui/button';
import { SubmitButton } from '../common/submit-button';

function subscribeToMode(onChange: () => void) {
  window.addEventListener('storage', onChange);
  return () => window.removeEventListener('storage', onChange);
}
const initialMode = () => false;

export function AnswerForm({
  action,
  draftKey,
  target,
  onCapture,
  onSubmitAnswer,
}: {
  action: (previous: string, form: FormData) => Promise<string>;
  onCapture: (active: boolean) => void;
  onSubmitAnswer: () => void;
  draftKey: string;
  target: Omit<ClipTarget, 'clipId'>;
}) {
  const storedMode = useSyncExternalStore(
    subscribeToMode,
    () => {
      try {
        return sessionStorage.getItem(draftKey + ':voice') === 'true';
      } catch {
        return false;
      }
    },
    initialMode,
  );
  const [selectedMode, setVoice] = useState<boolean | null>(null);
  const voice = selectedMode ?? storedMode;
  const [voiceReady, setVoiceReady] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const [error, submit, pending] = useActionState(async (previous: string, form: FormData) => {
    onSubmitAnswer();
    const result = await action(previous, form);
    if (!result) {
      try {
        const clip = sessionStorage.getItem(draftKey + ':clip');
        if (clip) sessionStorage.removeItem(draftKey + ':clip:' + clip);
        sessionStorage.removeItem(draftKey + ':clip');
        sessionStorage.removeItem(draftKey + ':voice');
        sessionStorage.removeItem(draftKey);
      } catch {
        /* Storage can be disabled. */
      }
    }
    return result;
  }, '');
  function choose(value: boolean) {
    setVoice(value);
    setVoiceReady(false);
    try {
      sessionStorage.setItem(draftKey + ':voice', String(value));
    } catch {
      /* Browser storage is optional. */
    }
  }
  useEffect(() => {
    try {
      const draft = sessionStorage.getItem(draftKey);
      if (input.current && !input.current.value && draft) input.current.value = draft;
    } catch {
      /* Submitting still works without browser storage. */
    }
  }, [draftKey, voice]);
  return (
    <form action={submit} onReset={(e) => e.preventDefault()} className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-body font-semibold">你的回答</span>
        <div role="group" aria-label="回答方式" className="bg-muted flex gap-1 rounded-full p-1">
          <Button
            type="button"
            variant={voice ? 'ghost' : 'secondary'}
            size="sm"
            aria-pressed={!voice}
            onClick={() => {
              if (voice) choose(false);
            }}
            disabled={pending}
          >
            <Keyboard aria-hidden />
            文字回答
          </Button>
          <Button
            type="button"
            variant={voice ? 'secondary' : 'ghost'}
            size="sm"
            aria-pressed={voice}
            onClick={() => {
              if (!voice) choose(true);
            }}
            disabled={pending}
          >
            <Mic aria-hidden />
            语音回答
          </Button>
        </div>
      </div>
      {voice ? (
        <VoiceAnswer
          target={target}
          draftKey={draftKey}
          disabled={pending}
          onReady={setVoiceReady}
          onCapture={onCapture}
        />
      ) : (
        <textarea
          ref={input}
          aria-label="你的回答"
          name="answer"
          id="answer"
          required
          maxLength={answerLimit}
          rows={5}
          readOnly={pending}
          onChange={(e) => {
            try {
              sessionStorage.setItem(draftKey, e.target.value);
            } catch {
              /* Storage is optional. */
            }
          }}
          className="border-input bg-background text-body w-full resize-y rounded-lg border p-3 leading-relaxed"
          placeholder="写下你的思路…"
        />
      )}
      {error && (
        <p role="alert" className="text-meta text-error-foreground">
          {error}
        </p>
      )}
      {(!voice || voiceReady) && (
        <div className="flex justify-end">
          <Button type="submit" disabled={pending}>
            {pending ? '正在保存…' : '提交回答'}
          </Button>
        </div>
      )}
    </form>
  );
}

export function EndControl({
  action,
  hasAnswers,
}: {
  action: () => Promise<void>;
  hasAnswers: boolean;
}) {
  const [confirm, setConfirm] = useState(false);
  if (!confirm)
    return (
      <Button variant="ghost" size="sm" onClick={() => setConfirm(true)}>
        结束面试
      </Button>
    );
  return (
    <div className="grid gap-2">
      <p className="text-meta text-muted-foreground">
        {hasAnswers
          ? '结束后会保存已提交的回答，并将本场加入复盘队列。'
          : '这场面试还没有提交回答。现在结束会记为未作答。'}
      </p>
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" onClick={() => setConfirm(false)}>
          继续面试
        </Button>
        <form action={action}>
          <SubmitButton variant="soft" size="sm" pendingLabel="正在结束…">
            确认结束
          </SubmitButton>
        </form>
      </div>
    </div>
  );
}
