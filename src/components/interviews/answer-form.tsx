'use client';
import { useActionState, useEffect, useState, useSyncExternalStore, useTransition } from 'react';
import Link from 'next/link';
import { Keyboard, Lightbulb, Mic } from 'lucide-react';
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
const submitRetry = '暂时无法提交，草稿仍在。请重试。';
export type Draft = 'none' | 'ready' | 'voice' | 'other';

export function answerDraft(
  voice: boolean,
  hasText: boolean,
  storedClip: boolean,
  phase: RecordingState['phase'],
): Draft {
  if (voice ? hasText : storedClip || phase === 'ready') return 'other';
  if (voice ? phase === 'ready' : hasText) return 'ready';
  if (voice && (phase === 'working' || storedClip)) return 'voice';
  return 'none';
}

export type PracticeGuide = { focus: string; points: string[] };

export function AnswerForm({
  action,
  draftKey,
  target,
  onCapture,
  onSubmitAnswer,
  end,
  hasAnswers,
  skip,
  hint,
  hintLevel,
  guide,
}: {
  skip?: () => Promise<string>;
  hint?: (level: 1 | 2) => Promise<string>;
  hintLevel?: 1 | 2;
  guide?: PracticeGuide;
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
  const [confirmation, setConfirmation] = useState<'end' | 'skip' | null>(null);
  const [auxError, setAuxError] = useState('');
  const [auxPending, startAction] = useTransition();
  function run(action: () => Promise<string>) {
    startAction(async () => {
      try {
        setAuxError(await action());
      } catch {
        setAuxError('操作未完成，请重试。');
      }
    });
  }
  const [typed, setTyped] = useState<string | null>(null);
  const text = typed ?? storedText;
  const [recording, setRecording] = useState<RecordingState>({ phase: 'idle', atRisk: false });
  const atRisk = voice && recording.atRisk;
  const voiceReady = recording.phase === 'ready';
  const draft = answerDraft(voice, Boolean(text.trim()), storedClip, recording.phase);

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
    if (confirmation === 'end') form.set('finish', 'yes');
    let result: string;
    try {
      result = await action(previous, form);
    } catch {
      return submitRetry;
    }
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
  const busy = pending || auxPending;
  const hasDraft = Boolean(
    text.trim() || storedClip || voiceReady || atRisk || recording.phase === 'working',
  );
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
        onSubmit={(event) => {
          if (
            busy ||
            draft === 'other' ||
            confirmation === 'skip' ||
            (confirmation === 'end' && draft !== 'ready')
          )
            event.preventDefault();
        }}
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
              disabled={busy || atRisk || !!confirmation}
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
              disabled={busy || !!confirmation}
            >
              <Mic aria-hidden />
              语音回答
            </Button>
          </div>
        </div>
        {hint && (
          <div className="grid justify-items-start gap-2">
            {hintLevel && guide && (
              <div className="bg-primary-soft text-primary-soft-foreground text-body rounded-item w-full p-3">
                <p className="font-semibold">{guide.focus}</p>
                {hintLevel === 1 ? (
                  <p>先说出题目里的关键条件，再解释你的做法和验证方式。</p>
                ) : guide.points.length ? (
                  <ul className="list-disc ps-5">
                    {guide.points.map((point) => (
                      <li key={point}>{point}</li>
                    ))}
                  </ul>
                ) : (
                  <p>先给出结论。说出一个会改结论的条件，再举例说明怎样验证。</p>
                )}
              </div>
            )}
            {hintLevel !== 2 && (
              <Button
                type="button"
                variant="soft"
                size="sm"
                disabled={busy || !!confirmation}
                onClick={() => run(() => hint(hintLevel ? 2 : 1))}
              >
                <Lightbulb aria-hidden />
                {hintLevel ? '看答题思路' : '给点提示'}
              </Button>
            )}
            <p className="text-meta text-muted-foreground">
              {hintLevel ? '已看提示 · 仅保存练习记录' : '看提示后仅保存练习记录，不生成复盘'}
            </p>
          </div>
        )}
        {voice ? (
          <VoiceAnswer
            target={target}
            draftKey={draftKey}
            disabled={busy || !!confirmation}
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
            readOnly={busy || !!confirmation}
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
        {!voice && !confirmation && text && (
          <p className="text-meta text-muted-foreground">草稿仅在此标签页保留</p>
        )}
        {!confirmation && draft === 'other' && (
          <p role="status" className="text-meta text-muted-foreground">
            另一种回答方式里还有草稿。切回后清理草稿，再提交当前回答。
          </p>
        )}
        {(error || auxError) && (
          <p role="alert" className="text-meta text-error-foreground">
            {error || auxError}
          </p>
        )}
        {pending && confirmation === 'end' && (
          <p role="status" className="text-meta text-muted-foreground">
            正在保存并结束…
          </p>
        )}
        {!confirmation && (!voice || voiceReady) && (
          <div className="flex justify-end">
            <Button type="submit" disabled={busy || draft === 'other'}>
              {pending ? '正在保存…' : '提交回答'}
            </Button>
          </div>
        )}
      </form>
      {!pending && (
        <footer className="flex flex-wrap items-start justify-between gap-3">
          {confirmation === 'end' ? (
            <EndConfirmation
              action={end}
              hasAnswers={hasAnswers}
              draft={draft}
              assisted={!!hintLevel}
              onCancel={() => setConfirmation(null)}
            />
          ) : confirmation === 'skip' && skip ? (
            <div className="grid gap-2">
              <p role="status" className="text-meta text-muted-foreground">
                {hasDraft ? '请先提交或清空草稿。' : '这题将记为未作答。'}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={busy || hasDraft}
                  onClick={() => {
                    onSubmitAnswer();
                    run(skip);
                  }}
                >
                  {auxPending ? '正在跳过…' : '跳过这题'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => setConfirmation(null)}
                >
                  继续回答
                </Button>
              </div>
            </div>
          ) : (
            <>
              <PauseInterview projectId={target.projectId} atRisk={atRisk} />
              <div className="flex flex-wrap gap-2">
                {skip && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy || atRisk}
                    onClick={() => setConfirmation('skip')}
                  >
                    跳过
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busy || atRisk}
                  onClick={() => setConfirmation('end')}
                >
                  结束面试
                </Button>
              </div>
            </>
          )}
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

type EndProps = {
  action: () => Promise<void>;
  hasAnswers: boolean;
  draft?: Draft;
  assisted?: boolean;
};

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
  assisted = false,
  onCancel,
}: EndProps & { onCancel: () => void }) {
  const [endError, confirmEnd, ending] = useActionState(async () => {
    try {
      await action();
      return '';
    } catch {
      return '暂时无法结束，请重试。';
    }
  }, '');
  const notice = {
    ready: assisted
      ? '提交后保留这段练习回答，不生成复盘。'
      : '这段回答还没提交。一起提交，复盘里就能看到它。',
    voice: '这段录音还没提交。请先完成录音和转写。',
    other: '另一种回答方式里还有草稿。请切回去检查。',
    none: hasAnswers
      ? assisted
        ? '已提交的练习回答会保留。'
        : '已提交的回答会保留，结束后自动生成复盘。'
      : '这场面试还没有提交回答。现在结束会记为未作答。',
  };
  return (
    <div className="grid gap-2">
      <p role="status" className="text-meta text-muted-foreground">
        {notice[draft]}
      </p>
      {endError && (
        <p role="alert" className="text-meta text-error-foreground">
          {endError}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {draft === 'ready' && (
          <Button type="submit" form="current-answer" name="finish" value="yes" size="sm">
            提交并结束
          </Button>
        )}
        <Button type="button" variant="secondary" size="sm" onClick={onCancel} disabled={ending}>
          继续面试
        </Button>
        {draft === 'none' && (
          <form action={confirmEnd}>
            <SubmitButton size="sm" pendingLabel="正在结束…">
              确认结束
            </SubmitButton>
          </form>
        )}
      </div>
    </div>
  );
}
