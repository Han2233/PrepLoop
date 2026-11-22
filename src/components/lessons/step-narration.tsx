'use client';
import { Square, Volume2 } from 'lucide-react';
import { narrationUrl } from '@/lib/narration';
import type { LessonStepTarget } from '@/lib/lesson';
import { useNarrationPlayer } from '../interviews/use-narration-player';
import { Button } from '../ui/button';

export function StepNarration({ target }: { target: LessonStepTarget }) {
  const { play, stop, playback } = useNarrationPlayer();
  const active = playback?.phase === 'playing' || playback?.phase === 'loading';
  return (
    <div className="grid justify-items-start gap-1">
      <Button
        type="button"
        size="sm"
        variant="secondary"
        aria-pressed={active}
        onClick={() => (active ? stop() : play(narrationUrl({ kind: 'lesson', ...target })))}
      >
        {active ? <Square aria-hidden /> : <Volume2 aria-hidden />}
        {playback?.phase === 'loading' ? '取消加载' : active ? '停止朗读' : '朗读本步'}
      </Button>
      {(playback?.phase === 'error' || playback?.phase === 'blocked') && (
        <p role="alert" className="text-caption text-error-foreground">
          讲解未能播放，可以重新朗读或查看讲解词。
        </p>
      )}
    </div>
  );
}
