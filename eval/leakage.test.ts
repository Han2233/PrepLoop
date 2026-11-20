import { expect, it } from 'vitest';
import scratch from './data/scratch/cases/dev/scratch-format-01.json';
import type { Dataset } from './dataset';
import { detectOverlaps, overlapLength, protectedTexts } from './leakage';
import { evalCaseSchema } from './schemas/case';

it('recognizes a JSON string with escaped Chinese text and newlines on the original physical line', async () => {
  const phrase = '甲乙丙丁戊己庚辛'.repeat(4);
  const escaped = [...phrase].map((char) => '\\u' + char.charCodeAt(0).toString(16)).join('');
  const serialized = '{"value":"' + escaped.slice(0, 60) + '\\n' + escaped.slice(60) + '"}';
  const result = await detectOverlaps(
    [{ ref: 'held/answer', text: phrase }],
    [{ path: 'content/fixture.json', text: '\n' + serialized }],
  );
  expect(result.matches).toEqual([
    { source: 'held/answer', path: 'content/fixture.json', line: 2 },
  ]);
});

it('counts normalized Unicode characters, finds an internal window across lines, and reports locations only', async () => {
  const word = '𠀀ＡＢＣ' + '检'.repeat(overlapLength - 4);
  const source = { ref: 'sample/answer', text: '开头' + word + '结尾' };
  const text = '标题\r\n\r\n𠀀a-b,c\n' + '检'.repeat(overlapLength - 4) + '。\n' + word;
  const result = await detectOverlaps(
    [source, { ...source, ref: 'sample/annotation' }],
    [{ path: 'src/prompt.ts', text }],
  );
  expect(result.matches).toEqual([
    { source: 'sample/answer', path: 'src/prompt.ts', line: 3 },
    { source: 'sample/annotation', path: 'src/prompt.ts', line: 3 },
  ]);
  expect(JSON.stringify(result)).not.toContain('检检');
});

it('keeps sub-threshold fragments and separate target files from forming a false match', async () => {
  const exact = '标'.repeat(overlapLength);
  const sources = [
    { ref: 'short', text: exact.slice(1) },
    { ref: 'exact', text: exact },
  ];
  const result = await detectOverlaps(sources, [
    { path: 'one.txt', text: exact.slice(1) },
    { path: 'two.txt', text: '标' },
  ]);
  expect(result).toEqual({ comparableFields: 1, scannedFiles: 2, matches: [] });
  expect((await detectOverlaps(sources, [{ path: 'one.txt', text: exact }])).matches).toEqual([
    { source: 'exact', path: 'one.txt', line: 1 },
  ]);
});

it('protects held-out answer material, raw and final human labels and hidden facts independently of split', () => {
  const original = evalCaseSchema.parse(scratch);
  const input = {
    ...original.input,
    context: [
      { utteranceId: 'candidate-before', speakerRole: 'candidate' as const, text: '占位' },
      { utteranceId: 'unknown-before', speakerRole: 'unknown' as const, text: '占位' },
      { utteranceId: 'interviewer-before', speakerRole: 'interviewer' as const, text: '占位' },
    ],
  };
  const point = {
    pointId: 'p',
    expectedPoint: '标记',
    judgeable: false,
    evidence: [{ utteranceId: 'answer', charStart: 0, charEnd: 1, quote: '这' }],
  };
  const dataset: Dataset = {
    cases: new Map([
      ['held', { data: { ...original, input, caseId: 'held' }, split: 'test' }],
      ['dev', { data: { ...original, caseId: 'dev' }, split: 'dev' }],
    ]),
    annotations: ['raw', 'final', 'dev-label'].map((path) => ({
      path,
      data: { caseId: path === 'dev-label' ? 'dev' : 'held', points: [point] },
    })),
    facts: new Map([
      [
        'sheet',
        {
          scenarioId: 'sheet',
          caseId: 'dev',
          unclearPoints: ['占位'],
          facts: [{ factId: 'f', text: '占位' }],
        },
      ],
    ]),
  };
  expect(
    protectedTexts(dataset)
      .map((r) => r.ref)
      .sort(),
  ).toEqual(
    [
      'held/answer',
      'held/candidate-before',
      'held/unknown-before',
      'raw/p/expectedPoint',
      'final/p/expectedPoint',
      'raw/p/evidence/0',
      'final/p/evidence/0',
      'hidden-facts/sheet/facts/f',
      'hidden-facts/sheet/unclearPoints/0',
    ].sort(),
  );
});
