import type { StageSentence } from './narration-sentences';

// The stage classroom's playback rules (O1-21). Pure, so the component only wires audio and
// navigation to these decisions. Modelled on OpenMAIC's playback engine; see openmaic-reference.md.

export type StageStep = {
  id: string;
  title: string;
  narration: string;
  /** The narration split into the sentences the stage speaks one at a time (O1-23). */
  sentences: StageSentence[];
  /** Practice is on and the question comes before the explanation. */
  questionFirst: boolean;
  /** The step's diagram can be operated (capacity, event order). */
  interactive: boolean;
};

export type PlayerMode = 'idle' | 'playing' | 'paused' | 'asking';
export type StopReason = 'question' | 'interactive' | 'end' | 'manual';

export type PlayerState = {
  mode: PlayerMode;
  /** Every start, jump or stop bumps the generation so late audio callbacks are ignored. */
  generation: number;
  autoplay: boolean;
  stopped: StopReason | null;
  /** Whether the learner was listening when the question was asked. */
  resumeAfterAsk: boolean;
};

export type PlayerEvent =
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'ask' }
  | { type: 'stop'; reason: StopReason }
  | { type: 'advance' }
  | { type: 'jump' }
  | { type: 'autoplay'; on: boolean };

export const initialPlayer = (autoplay = true): PlayerState => ({
  mode: 'idle',
  generation: 0,
  autoplay,
  stopped: null,
  resumeAfterAsk: false,
});

export function playerReducer(state: PlayerState, event: PlayerEvent): PlayerState {
  const next = (patch: Partial<PlayerState>) => ({
    ...state,
    ...patch,
    generation: state.generation + 1,
  });
  switch (event.type) {
    case 'play':
      return next({ mode: 'playing', stopped: null, resumeAfterAsk: false });
    case 'pause':
      return state.mode === 'playing' ? { ...state, mode: 'paused' } : state;
    case 'resume':
      return state.mode === 'paused' || state.mode === 'asking'
        ? { ...state, mode: 'playing', stopped: null, resumeAfterAsk: false }
        : state;
    case 'ask':
      return state.mode === 'asking'
        ? state
        : { ...state, mode: 'asking', resumeAfterAsk: state.mode === 'playing' };
    case 'stop':
      return next({ mode: 'idle', stopped: event.reason, resumeAfterAsk: false });
    case 'advance':
      // The next step starts playing as soon as the page shows it.
      return next({ mode: 'playing', stopped: null });
    case 'jump':
      return next({
        mode: state.mode === 'playing' ? 'playing' : 'idle',
        stopped: null,
        resumeAfterAsk: false,
      });
    case 'autoplay':
      return { ...state, autoplay: event.on };
  }
}

/** A step whose question comes first is not narrated until the learner has answered. */
export function stopBefore(step: StageStep | undefined): StopReason | null {
  if (!step) return 'end';
  return step.questionFirst ? 'question' : null;
}

/** What happens when the narration of step `index` has finished. */
export function afterStep(
  steps: readonly StageStep[],
  index: number,
  autoplay: boolean,
): { advance: true } | { advance: false; reason: StopReason } {
  if (steps[index]?.interactive) return { advance: false, reason: 'interactive' };
  if (index >= steps.length - 1) return { advance: false, reason: 'end' };
  if (!autoplay) return { advance: false, reason: 'manual' };
  return { advance: true };
}

const cjk = /[⺀-鿿豈-﫿＀-￯　-〿]/gu;

/**
 * Reading time used when there is no audio, or the audio is shorter than reading would be
 * (the offline speech adapter only plays a short cue): 150 ms per CJK character, 240 ms per
 * other word, at least two seconds, scaled by the learner's narration speed.
 */
export function estimateNarrationMs(text: string, rate = 1) {
  const cjkCount = (text.match(cjk) ?? []).length;
  const words = text.replace(cjk, ' ').split(/\s+/).filter(Boolean).length;
  return Math.round(Math.max(2000, cjkCount * 150 + words * 240) / rate);
}

/** Keys typed into fields, sliders or the diagram's own controls never drive playback. */
export function isPlaybackShortcutTarget(target: EventTarget | null) {
  if (!target || typeof (target as Element).closest !== 'function') return true;
  return !(target as Element).closest(
    'input, textarea, select, button, a, [contenteditable="true"], [role="slider"], [draggable="true"]',
  );
}

/** Space toggles narration only while listening mode is active, never hijacking reading scroll. */
export function shouldHandleSpaceShortcut(listening: boolean, mode: PlayerMode) {
  return listening || mode === 'playing';
}
