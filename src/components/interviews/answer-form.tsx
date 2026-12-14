'use client';
import { useActionState, useEffect, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { Keyboard, Mic } from 'lucide-react';
import type { ClipTarget } from '@/lib/answer-clips';
import { VoiceAnswer, type RecordingState } from './voice-answer';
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
  end,
  hasAnswers,
}: {
  action: (previous: string, form: FormData) => Promise<string>;
  onCapture: (active: boolean) => void;
  onSubmitAnswer: () => void;
  end: () => Promise<void>;
  hasAnswers: boolean;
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
  const storedText = useSyncExternalStore(
    subscribeToMode,
    () => {
      try {
        return sessionStorage.getItem(draftKey) ?? '';
      } catch {
        return '';
      }
    },
    () => '',
  );
  const storedClip = useSyncExternalStore(
    subscribeToMode,
    () => {
      try {
        return Boolean(sessionStorage.getItem(draftKey + ':clip'));
      } catch {
        return false;
      }
    },
    initialMode,
  );
  const [typed, setTyped] = useState<string | null>(null);
  const text = typed ?? storedText;
  const [recording, setRecording] = useState<RecordingState>({ phase: 'idle', atRisk: false });
  const atRisk = voice && recording.atRisk;
  const voiceReady = recording.phase === 'ready';
  const draft: Draft = (voice ? voiceReady : text.trim())
    ? 'ready'
    : voice && recording.phase === 'working'
      ? 'voice'
      : (voice ? text.trim() : storedClip || voiceReady)
        ? 'other'
        : 'none';

  useEffect(() => {
    if (!atRisk) return;
    function unload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = '';
    }
    function followLink(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        !(event.target instanceof Element)
      )
        return;
      const link = event.target.closest('a[href]');
      if (
        !(link instanceof HTMLAnchorElement) ||
        (link.target && link.target !== '_self') ||
        link.hasAttribute('download')
      )
        return;
      // External navigation already triggers the browser's unload confirmation.
      const next = new URL(link.href);
      if (
        next.origin !== window.location.origin ||
        (next.pathname === window.location.pathname && next.search === window.location.search)
      )
        return;
      if (!window.confirm('录音还没有保存。离开本页会放弃这段录音，确认离开？')) {
        event.preventDefault();
      }
    }
    window.addEventListener('beforeunload', unload);
    document.addEventListener('click', followLink, true);
    return () => {
      window.removeEventListener('beforeunload', unload);
      document.removeEventListener('click', followLink, true);
    };
  }, [atRisk]);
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

    try {
      sessionStorage.setItem(draftKey + ':voice', String(value));
    } catch {
      /* Browser storage is optional. */
    }
  }
  return (
    <>
      <form
        id="current-answer"
        action={submit}
        onReset={(e) => e.preventDefault()}
        className="grid gap-3"
      >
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
              disabled={pending || atRisk}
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
            onRecording={setRecording}
            onCapture={onCapture}
          />
        ) : (
          <textarea
            value={text}
            aria-label="你的回答"
            name="answer"
            id="answer"
            required
            maxLength={answerLimit}
            rows={5}
            readOnly={pending}
            onChange={(e) => {
              setTyped(e.target.value);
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
      {!pending && (
        <footer className="flex flex-wrap items-start justify-between gap-3">
          <PauseInterview projectId={target.projectId} atRisk={atRisk} />
          <EndControl action={end} hasAnswers={hasAnswers} draft={draft} />
        </footer>
      )}
    </>
  );
}

export function PauseInterview({ projectId, atRisk }: { projectId: string; atRisk: boolean }) {
  return atRisk ? (
    <div className="grid gap-2">
      <Button type="button" variant="secondary" size="sm" className="justify-self-start" disabled>
        稍后继续
      </Button>
      <p role="status" className="text-meta text-muted-foreground">
        请先保存录音，或放弃这段录音，再切换答题方式或离开。
      </p>
    </div>
  ) : (
    <Button asChild variant="secondary" size="sm">
      <Link href={'/projects/' + projectId}>稍后继续</Link>
    </Button>
  );
}

type Draft = 'none' | 'ready' | 'voice' | 'other';
type EndProps = { action: () => Promise<void>; hasAnswers: boolean; draft?: Draft };

export function EndControl(props: EndProps) {
  const [confirm, setConfirm] = useState(false);
  return confirm ? (
    <EndConfirmation {...props} onCancel={() => setConfirm(false)} />
  ) : (
    <Button type="button" variant="ghost" size="sm" onClick={() => setConfirm(true)}>
      结束面试
    </Button>
  );
}

export function EndConfirmation({
  action,
  hasAnswers,
  draft = 'none',
  onCancel,
}: EndProps & { onCancel: () => void }) {
  const notice = {
    ready: '这段回答还没提交。一起提交，复盘里就能看到它。',
    voice: '这段录音还没提交。请先完成录音和转写，或放弃这段回答。',
    other: '另一种回答方式里还有草稿。请切回去检查，或放弃这段回答。',
    none: hasAnswers
      ? '已提交的回答会保留，结束后自动生成复盘。'
      : '这场面试还没有提交回答。现在结束会记为未作答。',
  };
  return (
    <div className="grid gap-2">
      <p role="status" className="text-meta text-muted-foreground">
        {notice[draft]}
      </p>
      <div className="flex flex-wrap gap-2">
        {draft === 'ready' && (
          <Button type="submit" form="current-answer" name="finish" value="yes" size="sm">
            提交并结束
          </Button>
        )}
        <Button type="button" variant="secondary" size="sm" onClick={onCancel}>
          继续面试
        </Button>
        <form action={action}>
          <SubmitButton variant="ghost" size="sm" pendingLabel="正在结束…">
            {draft === 'none' ? '确认结束' : '放弃这段回答并结束'}
          </SubmitButton>
        </form>
      </div>
    </div>
  );
}
