import { expect, it } from 'vitest';
import { compareTrial } from './speech-comparison';
const ref = {
  terms: [['smart phone'], ['AI'], ['C++']],
  turns: [
    { speaker: 'a', startMs: 0, endMs: 800 },
    { speaker: 'b', startMs: 800, endMs: 1600 },
    { speaker: 'a', startMs: 1600, endMs: 2400 },
  ],
};
it('matches term aliases without partial English words and counts missed turns', () => {
  const rows = [
    { speaker: '7', startMs: 0, endMs: 800, text: 'smartphone said' },
    { speaker: '0', startMs: 800, endMs: 1600, text: '以及 C++' },
    { speaker: null, startMs: null, endMs: null, text: '嗯' },
  ];
  expect(compareTrial(ref, rows)).toMatchObject({
    termsFound: 2,
    turnsCorrect: 2,
    turnsTotal: 3,
    turnsWithoutUniqueLabel: 1,
    segmentsWithTime: 2,
  });
});
it('handles collapsed speakers, tied overlaps and empty output without inventing evidence', () => {
  const seg = { speaker: 'x', startMs: 0, endMs: 2400, text: '是' };
  expect(compareTrial(ref, [seg])).toMatchObject({ distinctSpeakers: 1, turnsCorrect: 2 });
  expect(compareTrial(ref, [seg, { ...seg, speaker: 'y' }])).toMatchObject({
    turnsWithoutUniqueLabel: 3,
    turnsCorrect: 0,
  });
  expect(compareTrial(ref, [])).toMatchObject({ termsFound: 0, turnsCorrect: 0, segments: 0 });
});
it('requires more than half a reference turn and does not double count overlapping segments from the same speaker', () => {
  const s = { speaker: 'x', startMs: 0, endMs: 300, text: '是' };
  expect(compareTrial(ref, [s, { ...s, startMs: 50 }]).turnsCorrect).toBe(0);
});
it('accepts optional spaces between a Latin abbreviation and a Chinese spelling in the reference', () => {
  expect(
    compareTrial({ ...ref, terms: [['C++', 'C加加']] }, [
      { speaker: null, startMs: null, endMs: null, text: '我用 c 加加' },
    ]).termsFound,
  ).toBe(1);
});
