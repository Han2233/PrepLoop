'use client';
import Link from 'next/link';
import { MessageCircle, Settings2, Square, Volume2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { ClipTarget } from '@/lib/answer-clips';
import { narrationUrl, type NarrationSettings } from '@/lib/narration';
import { Button } from '../ui/button';
import { AnswerForm } from './answer-form';
import { useNarrationPlayer } from './use-narration-player';

export function SpokenQuestion({
  target,
  question,
  settings,
  answer,
}: {
  target: Omit<ClipTarget, 'clipId'>;
  question: string;
  settings: NarrationSettings;
  answer: (previous: string, form: FormData) => Promise<string>;
}) {
  const { playback, play, stop } = useNarrationPlayer();
  const [capturing, setCapturing] = useState(false);
  const url = narrationUrl({
    kind: 'question',
    projectId: target.projectId,
    interviewId: target.interviewId,
    seq: String(target.seq),
  });
  const heard = 'preploop:spoken:' + target.interviewId + ':' + target.seq;
  const speak = useCallback(
    () =>
      play(url, () => {
        try {
          sessionStorage.setItem(heard, '1');
        } catch {
          /* Optional per-tab playback history. */
        }
      }),
    [url, heard, play],
  );
  useEffect(() => {
    if (!settings.autoRead) return;
    try {
      if (sessionStorage.getItem(heard)) return;
    } catch {
      /* Manual playback remains available. */
    }
    const timer = window.setTimeout(speak, 0);
    return () => window.clearTimeout(timer);
  }, [settings.autoRead, heard, speak]);
  const onCapture = useCallback(
    (active: boolean) => {
      if (active) stop();
      setCapturing(active);
    },
    [stop],
  );
  const active = playback?.phase === 'loading' || playback?.phase === 'playing';

  return (
    <>
      <div className="text-meta text-muted-foreground flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2">
          <MessageCircle aria-hidden className="text-primary size-4" />
          面试官
        </span>
        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="soft"
            type="button"
            disabled={capturing}
            onClick={() => (active ? stop() : speak())}
          >
            {active ? <Square aria-hidden /> : <Volume2 aria-hidden />}
            {playback?.phase === 'loading' ? '准备朗读…' : active ? '停止朗读' : '朗读题目'}
          </Button>
          <Button asChild size="icon" variant="ghost">
            <Link href="/account#voice-settings" aria-label="朗读设置" title="朗读设置">
              <Settings2 aria-hidden />
            </Link>
          </Button>
        </div>
      </div>
      <h2 className="text-title leading-relaxed font-semibold wrap-anywhere">{question}</h2>
      {playback?.phase === 'blocked' && (
        <p role="status" className="text-meta text-muted-foreground">
          浏览器需要你先点一次「朗读题目」。
        </p>
      )}
      {playback?.phase === 'error' && (
        <p role="alert" className="text-meta text-error-foreground">
          暂时无法朗读，可以重试或直接作答。
        </p>
      )}
      <div className="border-border-subtle border-t pt-4">
        <AnswerForm
          target={target}
          action={answer}
          draftKey={'preploop:answer:' + target.interviewId + ':' + target.seq}
          onCapture={onCapture}
          onSubmitAnswer={stop}
        />
      </div>
    </>
  );
}
