'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

type Playback = { url: string; phase: 'loading' | 'playing' | 'blocked' | 'error' };

export function useNarrationPlayer() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playback, setPlayback] = useState<Playback | null>(null);
  const release = useCallback(() => {
    const previous = audio.current;
    audio.current = null;
    if (!previous) return;
    previous.onended = previous.onplaying = previous.onerror = null;
    previous.pause();
    previous.removeAttribute('src');
    previous.load();
  }, []);
  const stop = useCallback(() => {
    release();
    setPlayback(null);
  }, [release]);
  const play = useCallback(
    (url: string, onStarted?: () => void) => {
      release();
      const player = new Audio();
      audio.current = player;
      setPlayback({ url, phase: 'loading' });
      player.onplaying = () => {
        if (audio.current !== player) return;
        setPlayback({ url, phase: 'playing' });
        onStarted?.();
      };
      player.onended = stop;
      const fail = (blocked: boolean) => {
        if (audio.current !== player) return;
        release();
        setPlayback({ url, phase: blocked ? 'blocked' : 'error' });
      };
      player.onerror = () => fail(false);
      player.src = url;
      void player
        .play()
        .catch((e: unknown) => fail(e instanceof DOMException && e.name === 'NotAllowedError'));
    },
    [release, stop],
  );
  useEffect(() => release, [release]);
  return { play, stop, playback };
}
