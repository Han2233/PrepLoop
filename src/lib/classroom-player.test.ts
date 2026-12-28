import { describe, expect, it } from 'vitest';
import {
  afterStep,
  estimateNarrationMs,
  initialPlayer,
  isPlaybackShortcutTarget,
  playerReducer,
  shouldHandleSpaceShortcut,
  stopBefore,
  type PlayerEvent,
  type StageStep,
} from './classroom-player';

const step = (id: string, patch: Partial<StageStep> = {}): StageStep => ({
  id,
  title: id,
  narration: '看这条记录。',
  sentences: [{ text: '看这条记录。' }],
  questionFirst: false,
  interactive: false,
  ...patch,
});

const run = (...events: PlayerEvent[]) => events.reduce(playerReducer, initialPlayer());

describe('playerReducer', () => {
  it('starts, pauses and resumes without losing the generation of the running narration', () => {
    const playing = run({ type: 'play' });
    expect(playing).toMatchObject({ mode: 'playing', generation: 1 });
    const paused = playerReducer(playing, { type: 'pause' });
    expect(paused).toMatchObject({ mode: 'paused', generation: 1 });
    expect(playerReducer(paused, { type: 'resume' })).toMatchObject({
      mode: 'playing',
      generation: 1,
    });
  });

  it('pauses for a question and remembers whether the learner was listening', () => {
    expect(run({ type: 'play' }, { type: 'ask' })).toMatchObject({
      mode: 'asking',
      resumeAfterAsk: true,
    });
    expect(run({ type: 'ask' })).toMatchObject({ mode: 'asking', resumeAfterAsk: false });
    // Continuing after the answer is the learner's choice, not automatic.
    expect(run({ type: 'play' }, { type: 'ask' }, { type: 'resume' })).toMatchObject({
      mode: 'playing',
      resumeAfterAsk: false,
    });
  });

  it('invalidates callbacks from a step that was stopped, advanced or left', () => {
    const playing = run({ type: 'play' });
    for (const event of [
      { type: 'stop', reason: 'end' },
      { type: 'advance' },
      { type: 'jump' },
    ] as const)
      expect(playerReducer(playing, event).generation).toBe(playing.generation + 1);
    expect(playerReducer(playing, { type: 'jump' }).mode).toBe('playing');
    expect(run({ type: 'jump' }).mode).toBe('idle');
    expect(run({ type: 'play' }, { type: 'stop', reason: 'interactive' })).toMatchObject({
      mode: 'idle',
      stopped: 'interactive',
    });
  });

  it('ignores pause and resume when nothing is playing or paused', () => {
    expect(run({ type: 'pause' }).mode).toBe('idle');
    expect(run({ type: 'resume' }).mode).toBe('idle');
    expect(run({ type: 'autoplay', on: false }).autoplay).toBe(false);
  });
});

describe('stop points', () => {
  const steps = [step('a'), step('b', { interactive: true }), step('c')];

  it('advances only while autoplay is on and nothing waits for the learner', () => {
    expect(afterStep(steps, 0, true)).toEqual({ advance: true });
    expect(afterStep(steps, 0, false)).toEqual({ advance: false, reason: 'manual' });
    expect(afterStep(steps, 1, true)).toEqual({ advance: false, reason: 'interactive' });
    expect(afterStep(steps, 2, true)).toEqual({ advance: false, reason: 'end' });
  });

  it('does not narrate an explanation that is still hidden behind its question', () => {
    expect(stopBefore(step('q', { questionFirst: true }))).toBe('question');
    expect(stopBefore(step('plain'))).toBeNull();
    expect(stopBefore(undefined)).toBe('end');
  });
});

describe('estimateNarrationMs', () => {
  it("reads CJK characters at 150 ms with a two second floor and the learner's speed", () => {
    expect(estimateNarrationMs('好')).toBe(2000);
    expect(estimateNarrationMs('一'.repeat(40))).toBe(6000);
    expect(estimateNarrationMs('一'.repeat(40), 1.2)).toBe(5000);
    expect(estimateNarrationMs('先看 Redis 缓存')).toBe(2000);
    expect(estimateNarrationMs('cache '.repeat(20))).toBe(4800);
  });
});

describe('isPlaybackShortcutTarget', () => {
  // A stand-in for an element: `closest` answers whether it sits inside a control.
  const inside = (control: boolean) =>
    ({ closest: () => (control ? {} : null) }) as unknown as Element;

  it('leaves keys alone inside fields, sliders, buttons and draggable items', () => {
    expect(isPlaybackShortcutTarget(inside(false))).toBe(true);
    expect(isPlaybackShortcutTarget(inside(true))).toBe(false);
    expect(isPlaybackShortcutTarget(null)).toBe(true);
  });

  it('guards Space playback shortcut to active listening mode so reading scroll is never hijacked', () => {
    expect(shouldHandleSpaceShortcut(false, 'idle')).toBe(false);
    expect(shouldHandleSpaceShortcut(false, 'paused')).toBe(false);
    expect(shouldHandleSpaceShortcut(false, 'asking')).toBe(false);
    expect(shouldHandleSpaceShortcut(true, 'idle')).toBe(true);
    expect(shouldHandleSpaceShortcut(true, 'paused')).toBe(true);
    expect(shouldHandleSpaceShortcut(false, 'playing')).toBe(true);
  });
});
