'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { CourseTarget } from '@/lib/classroom';
import {
  afterStep,
  estimateNarrationMs,
  initialPlayer,
  isPlaybackShortcutTarget,
  playerReducer,
  shouldHandleSpaceShortcut,
  stopBefore,
  type PlayerState,
  type StageStep,
} from '@/lib/classroom-player';
import { narrationUrl } from '@/lib/narration';

export type AudioPhase = 'none' | 'loading' | 'speaking' | 'silent';

export function stepHref(id: string) {
  return '?step=' + encodeURIComponent(id) + '#lesson-step';
}

const autoplayKey = 'preploop:lesson-autoplay';

type Run = {
  /** Bumped on every release; callbacks from an older narration compare and give up. */
  gen: number;
  index: number;
  /** Sentence of the step being spoken (O1-23). */
  sentence: number;
  started: boolean;
  audioDone: boolean;
  /** Reading-time budget, and how much of it has passed before `since`. */
  budget: number;
  elapsed: number;
  since: number;
};

/**
 * Drives the stage: one narration at a time, a reading-time floor so silent or very short audio
 * still gives the learner time, and navigation between steps through the URL (`?step=`).
 */
export function useLessonPlayer({
  steps,
  at,
  target,
  rate,
  listening = false,
}: {
  steps: readonly StageStep[];
  at: number;
  target: CourseTarget;
  rate: number;
  listening?: boolean;
}) {
  const router = useRouter();
  const [state, dispatch] = useReducer(playerReducer, undefined, () => initialPlayer(true));
  const [phase, setPhase] = useState<AudioPhase>('none');
  // The sentence the stage shows as spoken; kept while paused, cleared when playback stops.
  const [sentence, setSentence] = useState<number | null>(null);
  const startRef = useRef<(index: number, sentence?: number) => void>(() => undefined);
  const audio = useRef<HTMLAudioElement | null>(null);
  const timer = useRef<number | null>(null);
  const run = useRef<Run>({
    gen: 0,
    index: -1,
    sentence: 0,
    started: false,
    audioDone: false,
    budget: 0,
    elapsed: 0,
    since: 0,
  });
  const latest = useRef<{
    state: PlayerState;
    at: number;
    steps: readonly StageStep[];
    rate: number;
    listening: boolean;
  }>({ state, at, steps, rate, listening });
  const continueOnArrival = useRef(false);

  useEffect(() => {
    latest.current = { state, at, steps, rate, listening };
  });

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(autoplayKey);
      if (saved !== null) dispatch({ type: 'autoplay', on: saved === '1' });
    } catch {}
  }, []);

  const clearTimer = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const release = useCallback(() => {
    run.current.gen += 1;
    clearTimer();
    const player = audio.current;
    audio.current = null;
    if (player) {
      player.onended = player.onplaying = player.onerror = null;
      player.pause();
      player.removeAttribute('src');
      player.load();
    }
    setPhase('none');
  }, [clearTimer]);

  const finish = useCallback(
    (gen: number) => {
      if (gen !== run.current.gen) return;
      const { steps, state } = latest.current;
      const index = run.current.index;
      const following = run.current.sentence + 1;
      if (following < (steps[index]?.sentences.length ?? 0)) {
        startRef.current(index, following);
        return;
      }
      const decision = afterStep(steps, index, state.autoplay);
      release();
      if (!decision.advance) {
        setSentence(null);
        dispatch({ type: 'stop', reason: decision.reason });
        return;
      }
      const nextStep = steps[index + 1]!;
      continueOnArrival.current = true;
      dispatch({ type: 'advance' });
      router.push(stepHref(nextStep.id), { scroll: false });
    },
    [release, router],
  );

  const waitOut = useCallback(
    (gen: number) => {
      const left = run.current.budget - run.current.elapsed;
      if (left <= 50) finish(gen);
      else timer.current = window.setTimeout(() => finish(gen), left);
    },
    [finish],
  );

  // After the audio ends or fails, the rest of the reading time still passes before moving on.
  const settle = useCallback(
    (gen: number) => {
      if (gen !== run.current.gen) return;
      const r = run.current;
      r.audioDone = true;
      r.elapsed += Date.now() - r.since;
      r.since = Date.now();
      waitOut(gen);
    },
    [waitOut],
  );

  const start = useCallback(
    (index: number, at = 0) => {
      release();
      const { steps, rate } = latest.current;
      const step = steps[index];
      const blocked = stopBefore(step);
      run.current = {
        ...run.current,
        index,
        sentence: at,
        started: false,
        audioDone: false,
        elapsed: 0,
      };
      const line = step?.sentences[at];
      if (blocked || !step || !line) {
        setSentence(null);
        dispatch({ type: 'stop', reason: blocked ?? 'end' });
        return;
      }
      const gen = run.current.gen;
      run.current = {
        gen,
        index,
        sentence: at,
        started: true,
        audioDone: false,
        budget: estimateNarrationMs(line.text, rate),
        elapsed: 0,
        since: Date.now(),
      };
      setSentence(at);
      const player = new Audio();
      audio.current = player;
      setPhase('loading');
      player.onplaying = () => {
        if (gen === run.current.gen) setPhase('speaking');
      };
      player.onended = () => settle(gen);
      const silent = () => {
        if (gen !== run.current.gen) return;
        setPhase('silent');
        settle(gen);
      };
      player.onerror = silent;
      player.src = narrationUrl({
        kind: 'lesson',
        ...target,
        stepId: step.id,
        sentence: String(at),
      });
      void player.play().catch(silent);
      // Speech is synthesized on demand; asking for the next sentence early avoids a pause later.
      const nextLine = step.sentences[at + 1]
        ? { stepId: step.id, sentence: String(at + 1) }
        : steps[index + 1] && !steps[index + 1]!.questionFirst
          ? { stepId: steps[index + 1]!.id, sentence: '0' }
          : null;
      if (nextLine)
        void fetch(narrationUrl({ kind: 'lesson', ...target, ...nextLine })).catch(() => undefined);
    },
    [release, settle, target],
  );
  useEffect(() => {
    startRef.current = start;
  }, [start]);

  const hold = useCallback(() => {
    const r = run.current;
    if (timer.current !== null) clearTimer();
    r.elapsed += Date.now() - r.since;
    r.since = Date.now();
    audio.current?.pause();
  }, [clearTimer]);

  const play = useCallback(() => {
    dispatch({ type: 'play' });
    start(latest.current.at);
  }, [start]);

  const pause = useCallback(() => {
    if (latest.current.state.mode !== 'playing') return;
    hold();
    dispatch({ type: 'pause' });
  }, [hold]);

  const resume = useCallback(() => {
    const { state, at } = latest.current;
    const r = run.current;
    const held = state.mode === 'paused' || state.mode === 'asking';
    if (!held || !r.started || r.index !== at) {
      play();
      return;
    }
    dispatch({ type: 'resume' });
    r.since = Date.now();
    if (!r.audioDone && audio.current) void audio.current.play().catch(() => settle(r.gen));
    else waitOut(r.gen);
  }, [play, settle, waitOut]);

  const ask = useCallback(() => {
    if (latest.current.state.mode === 'playing') hold();
    dispatch({ type: 'ask' });
  }, [hold]);

  const go = useCallback(
    (index: number) => {
      const { steps, state } = latest.current;
      const step = steps[index];
      if (!step) return;
      continueOnArrival.current = state.mode === 'playing';
      release();
      dispatch({ type: 'jump' });
      router.push(stepHref(step.id), { scroll: false });
    },
    [release, router],
  );

  /** Plays from one sentence of the current step, as when the learner clicks it in the transcript. */
  const seek = useCallback(
    (at: number) => {
      dispatch({ type: 'play' });
      start(latest.current.at, at);
    },
    [start],
  );

  const setAutoplay = useCallback((on: boolean) => {
    dispatch({ type: 'autoplay', on });
    try {
      window.localStorage.setItem(autoplayKey, on ? '1' : '0');
    } catch {}
  }, []);

  // The URL decides the step. Arriving at another step keeps playing only if it was playing.
  useEffect(() => {
    if (run.current.index === at) return;
    // Links in the reading card navigate without the player; keep narrating if it was playing.
    if (continueOnArrival.current || latest.current.state.mode === 'playing') {
      continueOnArrival.current = false;
      start(at);
      return;
    }
    release();
    setSentence(null);
    run.current = {
      ...run.current,
      index: at,
      sentence: 0,
      started: false,
      audioDone: false,
      elapsed: 0,
    };
    if (latest.current.state.mode !== 'idle') dispatch({ type: 'jump' });
  }, [at, release, start]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
      if (!isPlaybackShortcutTarget(event.target)) return;
      const { state, at, listening } = latest.current;
      if (event.key === ' ') {
        if (!shouldHandleSpaceShortcut(listening, state.mode)) return;
        event.preventDefault();
        if (state.mode === 'playing') pause();
        else if (state.mode === 'paused' || state.mode === 'asking') resume();
        else play();
      } else if (event.key === 'ArrowRight') go(at + 1);
      else if (event.key === 'ArrowLeft') go(at - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, pause, play, resume]);

  useEffect(() => release, [release]);

  return { state, phase, sentence, play, pause, resume, ask, go, seek, setAutoplay };
}
