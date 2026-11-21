import { expect, it, vi } from 'vitest';
import { observeDuration } from './audio-timeline';

it('uses already loaded metadata on mount and follows late duration changes', () => {
  const audio = Object.assign(new EventTarget(), { duration: 67.955 });
  const update = vi.fn();
  const stop = observeDuration(audio, update);
  expect(update).toHaveBeenLastCalledWith(67955);
  audio.duration = Infinity;
  audio.dispatchEvent(new Event('durationchange'));
  expect(update).toHaveBeenLastCalledWith(0);
  audio.duration = 38.38;
  audio.dispatchEvent(new Event('loadedmetadata'));
  expect(update).toHaveBeenLastCalledWith(38380);
  stop();
  audio.dispatchEvent(new Event('durationchange'));
  expect(update).toHaveBeenCalledTimes(3);
});
