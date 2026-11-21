import { expect, it } from 'vitest';
import type { ReportFinding, ReportQuestion, ReportSpeech } from './review-detail';
import {
  audioMarks,
  evidenceAudioLabel,
  placeMarks,
  questionRange,
  rangeLabel,
  speechAt,
  speechRange,
} from './review-audio';
const precise = speechRange('segment', 120, 740)!;
const chunk = speechRange('chunk', 740, 3000)!;
const speech: ReportSpeech[] = [
  { id: 'intro', text: '', role: 'interviewer' },
  { id: 'q', text: '', role: 'interviewer', range: precise },
  { id: 'a', text: '', role: 'candidate', range: chunk },
  { id: 'b', text: '', role: 'candidate', range: chunk },
];
const byId = new Map(speech.map((u) => [u.id, u]));
const example: ReportFinding = {
  id: 'ok',
  verdict: 'keep',
  claim: '已核验',
  issueType: null,
  skill: null,
  criterion: null,
  sources: [],
  reason: null,
  action: null,
  evidence: ['a', 'b', 'intro'].map((id) => ({
    revisionId: 'v',
    utteranceId: id,
    charStart: 0,
    charEnd: 1,
    quote: '字',
  })),
};
const main: ReportQuestion = {
  id: 'first',
  main: 1,
  followUp: 0,
  focus: null,
  questionIds: ['intro', 'q'],
  answerIds: ['a'],
  answered: true,
  findings: [example, { ...example, id: 'withdrawn', verdict: 'withdraw' }],
};
it('rejects absent, reversed or invented precision and displays short ranges without collapsing them', () => {
  for (const [p, s, e] of [
    ['none', 0, 10],
    ['word', 0, 10],
    ['segment', null, 20],
    ['chunk', -1, 4],
    ['chunk', 4, 4],
    ['segment', 4, 2],
    ['segment', 0, Infinity],
  ] as const)
    expect(speechRange(p, s, e)).toBeNull();
  expect(rangeLabel(precise)).toBe('0:00.12–0:00.74');
  expect(rangeLabel(chunk)).toBe('0:00.74–0:03 · 分块范围');
});
it('keeps both speakers or split utterances active for overlapping ranges and clears gaps', () => {
  expect(speechAt(speech, null)).toEqual([]);
  expect(speechAt(speech, 119)).toEqual([]);
  expect(speechAt(speech, 120).map((u) => u.id)).toEqual(['q']);
  expect(speechAt(speech, 740).map((u) => u.id)).toEqual(['a', 'b']);
  expect(speechAt(speech, 3000)).toEqual([]);
});
it('only marks valid saved ranges and keeps each citation independently reachable', () => {
  expect(questionRange(main, byId)).toBe(precise);
  const follow = {
    ...main,
    id: 'follow',
    followUp: 1,
    questionIds: ['intro'],
    answerIds: ['b'],
    findings: [],
  };
  const marks = audioMarks([main, follow], byId);
  expect(marks.topics.map((m) => [m.label, m.range])).toEqual([
    ['Q1', precise],
    ['1.1', chunk],
  ]);
  expect(marks.feedback.map((m) => m.fragment)).toEqual(['f-ok', 'f-ok/1']);
  expect(placeMarks(marks.feedback, 4000, 320, 24).map((m) => m.lane)).toEqual([0, 1]);
  expect(placeMarks(marks.feedback, 740, 320, 24)).toEqual([]);
});

it('distinguishes whole answer clips from recordings without usable timestamps', () => {
  expect(evidenceAudioLabel({ ...speech[0]!, audioId: 'clip' }, false)).toBe('整段回答');
  expect(evidenceAudioLabel(speech[0], true)).toBe('仅文字定位');
  expect(evidenceAudioLabel(speech[0], false)).toBeUndefined();
  expect(evidenceAudioLabel(speech[2], true)).toBe(rangeLabel(chunk));
});
