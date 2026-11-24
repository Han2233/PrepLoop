import { expect, it } from 'vitest';
import { sendsOnEnter } from './enter-to-send';

const enter = { key: 'Enter', shiftKey: false, isComposing: false, keyCode: 13 };

it('sends on Enter but keeps Shift+Enter line breaks and IME candidate confirmation', () => {
  expect(sendsOnEnter(enter)).toBe(true);
  expect(sendsOnEnter({ ...enter, shiftKey: true })).toBe(false);
  expect(sendsOnEnter({ ...enter, isComposing: true })).toBe(false);
  expect(sendsOnEnter({ ...enter, keyCode: 229 })).toBe(false);
  expect(sendsOnEnter({ ...enter, key: 'a', keyCode: 65 })).toBe(false);
});
