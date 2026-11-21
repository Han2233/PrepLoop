import { expect, it } from 'vitest';
import { assignCandidate, correctionRows, type EditRow } from '../../lib/transcript-correction';
import { compileCorrection } from './transcript-correction';

const segment = { speakerLabel: '0', timingPrecision: 'segment', startMs: 100, endMs: 420 };
const missing = { speakerLabel: null, timingPrecision: 'none', startMs: null, endMs: null };
function line(
  from: number,
  to: number,
  part: EditRow['part'],
  role: EditRow['role'] = part === 'answer' ? 'candidate' : 'interviewer',
): EditRow {
  return { from, to, part, role, text: '测试发言' };
}
it('keeps split and merged timing at the available range and preserves excluded speech', () => {
  const result = compileCorrection(
    [segment, segment, { ...segment, startMs: 500, endMs: 850 }, missing],
    [
      line(1, 1, 'main'),
      line(1, 1, 'question'),
      line(2, 3, 'answer'),
      line(4, 4, 'outside', 'unknown'),
    ],
  );
  expect(result.speech.map((u) => [u.timingPrecision, u.startMs, u.endMs])).toEqual([
    ['chunk', 100, 420],
    ['chunk', 100, 420],
    ['chunk', 100, 850],
    ['none', null, null],
  ]);
  expect(result.groups).toEqual([
    { parent: null, followUpIndex: 0, question: [0, 1], answer: [2] },
  ]);
  const mixed = compileCorrection(
    [segment, segment, missing],
    [line(1, 1, 'main'), line(2, 3, 'answer')],
  );
  expect(mixed.speech[1]).toMatchObject({
    speakerLabel: null,
    timingPrecision: 'none',
    startMs: null,
    endMs: null,
  });
  expect(mixed.speech[0]?.timingPrecision).toBe('segment');
});
it('links follow-ups to their main question and restarts numbering for a new topic', () => {
  const parts = [
    'main',
    'answer',
    'follow_up',
    'answer',
    'follow_up',
    'main',
    'follow_up',
  ] as const;
  const rows = parts.map((p, i) => line(i + 1, i + 1, p));
  expect(
    compileCorrection(
      rows.map(() => segment),
      rows,
    ).groups.map((g) => [g.parent, g.followUpIndex]),
  ).toEqual([
    [null, 0],
    [0, 1],
    [0, 2],
    [null, 0],
    [3, 1],
  ]);
});
it('rejects missing segments, invalid boundaries, unconfirmed answers and client-supplied times', () => {
  for (const rows of [
    [line(1, 1, 'main'), line(3, 3, 'answer')],
    [line(1, 1, 'main'), line(2, 2, 'outside')],
    [line(1, 1, 'follow_up'), line(2, 2, 'answer')],
    [line(1, 1, 'answer'), line(2, 2, 'main')],
    [line(1, 1, 'main'), line(2, 2, 'answer', 'unknown')],
    [line(1, 1, 'main'), line(2, 2, 'answer'), line(2, 2, 'question')],
  ])
    expect(() => compileCorrection([segment, segment], rows)).toThrow();
  expect(correctionRows.safeParse([{ ...line(1, 1, 'main'), startMs: 26 }]).success).toBe(false);
});
it('assigns only identified speakers and leaves additional speakers unconfirmed', () => {
  const rows = ['A', 'B', 'B', 'A', null].map((speakerLabel, i) => ({
    ...line(i + 1, i + 1, 'outside', 'unknown'),
    speakerLabel,
  }));
  expect(assignCandidate(rows, 'A').map((r) => [r.role, r.part])).toEqual([
    ['candidate', 'outside'],
    ['interviewer', 'main'],
    ['interviewer', 'question'],
    ['candidate', 'answer'],
    ['unknown', 'outside'],
  ]);
  expect(assignCandidate([...rows, { ...rows[0]!, speakerLabel: 'C' }], 'A')[1]?.role).toBe(
    'unknown',
  );
});
