import { expect, it } from 'vitest';
import { parseByteRange } from './byte-range';

it.each([
  [null, 'full'],
  ['items=0-1', 'full'],
  ['bytes=0-1,4-5', 'full'],
  ['bytes=0-0', { start: 0, end: 0 }],
  ['bytes=3-6', { start: 3, end: 6 }],
  ['BYTES=8-', { start: 8, end: 9 }],
  ['bytes=-3', { start: 7, end: 9 }],
  ['bytes=-12345678901234567890123', { start: 0, end: 9 }],
  ['bytes=5-99999999999999999999', { start: 5, end: 9 }],
  ['bytes=10-', 'unsatisfiable'],
  ['bytes=9-3', 'unsatisfiable'],
  ['bytes=-0', 'unsatisfiable'],
  ['bytes=-', 'unsatisfiable'],
  ['bytes=invalid', 'unsatisfiable'],
  ['bytes=99999999999999999999-', 'unsatisfiable'],
] as const)('interprets %s against ten bytes', (header, expected) => {
  expect(parseByteRange(header, 10)).toEqual(expected);
});
it('has no satisfiable bytes in an empty representation', () => {
  expect(parseByteRange('bytes=0-', 0)).toBe('unsatisfiable');
});
