'use client';
import {
  useActionState,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Keyboard, Lightbulb, Mic, NotebookPen } from 'lucide-react';
import type { ClipTarget } from '@/lib/answer-clips';
import type { RoleArchetype, ScratchpadMode } from '@/lib/role-archetype';
import { cn } from '@/lib/utils';
import { defaultScratchpadMode, ScratchpadPanel } from './scratchpad-panel';
import { VoiceAnswer, type RecordingState } from './voice-answer';
import { answerLimit } from '@/lib/interviews';
import { Button } from '../ui/button';
import { SubmitButton } from '../common/submit-button';

const draftListeners = new Set<() => void>();
function notifyDraftChange() {
  for (const listener of draftListeners) listener();
}
function subscribeToMode(onChange: () => void) {
  draftListeners.add(onChange);
  window.addEventListener('storage', onChange);
  return () => {
    draftListeners.delete(onChange);
    window.removeEventListener('storage', onChange);
  };
}
const initialMode = () => false;
const submitRetry = '暂时无法提交，草稿仍在。请重试。';
export type Draft = 'none' | 'ready' | 'voice' | 'other';

export function isSubmitShortcut(event: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  isComposing?: boolean;
}) {
  return (event.metaKey || event.ctrlKey) && event.key === 'Enter' && !event.isComposing;
}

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
  archetype = 'design_general',
}: {
  skip?: () => Promise<string>;
  hint?: (level: 1 | 2) => Promise<string>;
  hintLevel?: 1 | 2;
  guide?: PracticeGuide;
  archetype?: RoleArchetype;
  action: (previous: string, form: FormData) => Promise<string>;
  onCapture: (active: boolean) => void;
  onSubmitAnswer: () => void;
  end: () => Promise<void>;
  hasAnswers: boolean;
  draftKey: string;
  target: Omit<ClipTarget, 'clipId'>;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const allowSkipSubmit = useRef(false);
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
  const [leaveTarget, setLeaveTarget] = useState<string | null>(null);
  const [voiceResetKey, setVoiceResetKey] = useState(0);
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
  const [scratchpadOpen, setScratchpadOpen] = useState(false);
  const [scratchpadMode, setScratchpadMode] = useState<ScratchpadMode>(() =>
    defaultScratchpadMode(archetype),
  );
  const [scratchpadText, setScratchpadText] = useState('');
  const [includeScratchpad, setIncludeScratchpad] = useState(true);
  const [recording, setRecording] = useState<RecordingState>({ phase: 'idle', atRisk: false });
  const atRisk = voice && recording.atRisk;
  const voiceReady = recording.phase === 'ready';
  const hasScratchpadDraft = includeScratchpad && Boolean(scratchpadText.trim());
  const draft = answerDraft(
    voice,
    voice ? Boolean(text.trim()) : Boolean(text.trim() || hasScratchpadDraft),
    storedClip,
    recording.phase,
  );

  const clearTextDraft = useCallback(() => {
    setTyped('');
    try {
      sessionStorage.removeItem(draftKey);
    } catch {
      /* Browser storage is optional. */
    }
    notifyDraftChange();
  }, [draftKey]);

  const clearVoiceDraft = useCallback(() => {
    try {
      const clip = sessionStorage.getItem(draftKey + ':clip');
      if (clip) sessionStorage.removeItem(draftKey + ':clip:' + clip);
      sessionStorage.removeItem(draftKey + ':clip');
    } catch {
      /* Browser storage is optional. */
    }
    setRecording({ phase: 'idle', atRisk: false });
    setVoiceResetKey((key) => key + 1);
    notifyDraftChange();
  }, [draftKey]);

  const clearOtherDraft = useCallback(() => {
    if (voice) clearTextDraft();
    else clearVoiceDraft();
  }, [voice, clearTextDraft, clearVoiceDraft]);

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
      event.preventDefault();
      setLeaveTarget(next.pathname + next.search + next.hash);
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
    if (includeScratchpad && scratchpadText.trim()) {
      form.set('scratchpadMode', scratchpadMode);
      form.set('scratchpadContent', scratchpadText);
    } else {
      form.delete('scratchpadMode');
      form.delete('scratchpadContent');
    }
    let result: string;
    try {
      result = await action(previous, form);
    } catch {
      return submitRetry;
    }
    if (!result) {
      setScratchpadText('');
      try {
        const clip = sessionStorage.getItem(draftKey + ':clip');
        if (clip) sessionStorage.removeItem(draftKey + ':clip:' + clip);
        sessionStorage.removeItem(draftKey + ':clip');
        sessionStorage.removeItem(draftKey + ':voice');
        sessionStorage.removeItem(draftKey);
      } catch {
        /* Storage can be disabled. */
      }
      notifyDraftChange();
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
    notifyDraftChange();
  }
  function submitCurrentFromSkip() {
    setConfirmation(null);
    allowSkipSubmit.current = true;
    formRef.current?.requestSubmit();
  }
  function clearDraftAndSkip() {
    if (!skip) return;
    clearTextDraft();
    clearVoiceDraft();
    setConfirmation(null);
    onSubmitAnswer();
    run(skip);
  }
  return (
    <>
      <form
        ref={formRef}
        id="current-answer"
        action={submit}
        onReset={(e) => e.preventDefault()}
        onSubmit={(event) => {
          const skipOverride = allowSkipSubmit.current;
          allowSkipSubmit.current = false;
          if (
            busy ||
            draft === 'other' ||
            (confirmation === 'skip' && !skipOverride && draft !== 'ready') ||
            (confirmation === 'end' && draft !== 'ready')
          ) {
            event.preventDefault();
            return;
          }
          if (confirmation === 'skip') setConfirmation(null);
        }}
        className="grid gap-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-body font-semibold">你的回答</span>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant={scratchpadOpen ? 'soft' : 'ghost'}
              size="sm"
              aria-pressed={scratchpadOpen}
              disabled={busy || confirmation === 'end'}
              onClick={() => setScratchpadOpen((open) => !open)}
            >
              <NotebookPen aria-hidden />
              工作台草稿板
            </Button>
            <div
              role="group"
              aria-label="回答方式"
              className="bg-muted flex gap-1 rounded-full p-1"
            >
              <Button
                type="button"
                variant={voice ? 'ghost' : 'secondary'}
                size="sm"
                aria-pressed={!voice}
                onClick={() => {
                  if (voice) choose(false);
                }}
                disabled={busy || atRisk || confirmation === 'end'}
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
                disabled={busy || confirmation === 'end'}
              >
                <Mic aria-hidden />
                语音回答
              </Button>
            </div>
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
                disabled={busy || confirmation === 'end'}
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
        <div className={cn('grid gap-3', scratchpadOpen && 'lg:grid-cols-2 lg:items-start')}>
          <div className="grid min-w-0 gap-3">
            {voice ? (
              <VoiceAnswer
                key={voiceResetKey}
                target={target}
                draftKey={draftKey}
                disabled={busy || confirmation === 'end'}
                onRecording={setRecording}
                onCapture={onCapture}
                onClipChange={notifyDraftChange}
              />
            ) : (
              <textarea
                value={text}
                aria-label="你的回答"
                name="answer"
                id="answer"
                required={!hasScratchpadDraft}
                maxLength={answerLimit}
                rows={scratchpadOpen ? 8 : 5}
                readOnly={busy || confirmation === 'end'}
                onChange={(e) => {
                  setTyped(e.target.value);
                  try {
                    sessionStorage.setItem(draftKey, e.target.value);
                  } catch {
                    /* Storage is optional. */
                  }
                  notifyDraftChange();
                }}
                onKeyDown={(e) => {
                  if (
                    !isSubmitShortcut({
                      key: e.key,
                      metaKey: e.metaKey,
                      ctrlKey: e.ctrlKey,
                      isComposing: e.nativeEvent.isComposing,
                    })
                  )
                    return;
                  if (busy || confirmation === 'end' || draft === 'other') return;
                  e.preventDefault();
                  formRef.current?.requestSubmit();
                }}
                className="border-input bg-background text-body w-full resize-y rounded-lg border p-3 leading-relaxed"
                placeholder="写下你的思路…"
              />
            )}
          </div>
          {scratchpadOpen && (
            <ScratchpadPanel
              mode={scratchpadMode}
              onModeChange={setScratchpadMode}
              value={scratchpadText}
              onChange={setScratchpadText}
              includeWithAnswer={includeScratchpad}
              onIncludeChange={setIncludeScratchpad}
              disabled={busy || confirmation === 'end'}
            />
          )}
        </div>
        {!voice && confirmation !== 'end' && text && (
          <p className="text-meta text-muted-foreground">草稿仅在此标签页保留</p>
        )}
        {confirmation !== 'end' && draft === 'other' && (
          <div
            role="status"
            className="bg-muted rounded-item flex flex-wrap items-center justify-between gap-2 px-3 py-2"
          >
            <p className="text-meta text-muted-foreground">
              {voice
                ? '文字回答里还有草稿，清空后即可提交语音回答。'
                : '语音回答里还有录音草稿，清空后即可提交文字回答。'}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="soft"
                disabled={busy}
                onClick={clearOtherDraft}
              >
                清空另一草稿
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy || atRisk}
                onClick={() => choose(!voice)}
              >
                {voice ? '切回文字回答' : '切回语音回答'}
              </Button>
            </div>
          </div>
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
        {confirmation !== 'end' && (!voice || voiceReady) && (
          <div className="flex flex-wrap items-center justify-end gap-3">
            <span className="text-caption text-subtle-foreground">⌘/Ctrl + Enter 提交</span>
            <Button type="submit" disabled={busy || draft === 'other'}>
              {pending ? '正在保存…' : '提交回答'}
            </Button>
          </div>
        )}
      </form>
      {leaveTarget && atRisk && (
        <div
          role="status"
          className="bg-muted rounded-item flex flex-wrap items-center justify-between gap-2 px-3 py-2"
        >
          <p className="text-meta text-muted-foreground">
            录音还没有保存。离开本页会放弃这段录音，确认离开？
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={() => {
                const destination = leaveTarget;
                setLeaveTarget(null);
                router.push(destination);
              }}
            >
              放弃录音并离开
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setLeaveTarget(null)}
            >
              留在当前页
            </Button>
          </div>
        </div>
      )}
      {!pending && (
        <footer className="flex flex-wrap items-start justify-between gap-3">
          {confirmation === 'end' ? (
            <EndConfirmation
              action={end}
              hasAnswers={hasAnswers}
              draft={draft}
              assisted={!!hintLevel}
              onClearOtherDraft={draft === 'other' ? clearOtherDraft : undefined}
              onCancel={() => setConfirmation(null)}
            />
          ) : confirmation === 'skip' && skip ? (
            <div role="status" className="bg-muted rounded-item grid w-full gap-2 px-3 py-2.5">
              <p className="text-meta text-muted-foreground">
                {hasDraft
                  ? '当前还有未提交的草稿。可以直接提交当前回答，或清空草稿后跳过这题。'
                  : '这题将记为未作答。'}
              </p>
              <div className="flex flex-wrap gap-2">
                {hasDraft ? (
                  <>
                    {draft === 'ready' && (
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy}
                        onClick={submitCurrentFromSkip}
                      >
                        提交当前回答
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={busy || atRisk}
                      onClick={clearDraftAndSkip}
                    >
                      {auxPending ? '正在跳过…' : '清空并跳过'}
                    </Button>
                  </>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      onSubmitAnswer();
                      run(skip);
                    }}
                  >
                    {auxPending ? '正在跳过…' : '跳过这题'}
                  </Button>
                )}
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
  onClearOtherDraft?: () => void;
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
  onClearOtherDraft,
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
    other: '另一种回答方式里还有草稿。请切回去检查，或清空另一草稿。',
    none: hasAnswers
      ? assisted
        ? '已提交的练习回答会保留。'
        : '已提交的回答会保留，结束后自动生成复盘。'
      : '这场面试还没有提交回答。现在结束会记为未作答。',
  };
  return (
    <div className="bg-muted rounded-item grid w-full gap-2 px-3 py-2.5">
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
        {draft === 'other' && onClearOtherDraft && (
          <Button type="button" variant="soft" size="sm" onClick={onClearOtherDraft}>
            清空另一草稿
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
