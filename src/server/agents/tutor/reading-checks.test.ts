import { expect, it } from 'vitest';
import {
  openingIdentifiers,
  readingEdits,
  readingIssues,
  type ReadingCheck,
} from './reading-checks';
import { auditLesson } from './index';
import { FakeLLM } from '../../ai/fake';
import { createModelAdapter } from '../../ai/model';

const opening = '先看 ETA 和 slack。图上还有货船 Aurora。';
const line = '两份清单都没有丙，第二份比第一份多保留的是丙。';
const fields = new Map([
  ['step-1.narration', opening],
  ['step-2.caption', line],
]);
const reading: ReadingCheck = {
  opening: [
    { term: 'ETA', role: 'term', gloss: null },
    { term: 'slack', role: 'term', gloss: null },
    { term: 'Aurora', role: 'label', gloss: null },
  ],
  comparison: {
    field: 'step-2.caption',
    quote: '第二份比第一份多保留的是丙',
    baseline: ['甲'],
    compared: ['甲', '乙'],
    claimed: ['丙'],
    scope: 'all',
  },
};

it('requires the first spoken identifiers to be accounted for and flags all unexplained terms together', () => {
  expect(openingIdentifiers(opening)).toEqual(['ETA', 'slack', 'Aurora']);
  expect(readingIssues({ ...reading, opening: reading.opening.slice(1) }, fields)).not.toEqual([]);
  const edit = readingEdits(reading, fields).find((e) => e.quote === opening);
  expect(edit?.instruction).toContain('ETA、slack');
  expect(edit?.instruction).not.toContain('Aurora');
  const clear = new Map(fields).set('step-1.narration', '船预计几点到，这个时间叫 ETA。');
  const defined: ReadingCheck = {
    opening: [{ term: 'ETA', role: 'term', gloss: '船预计几点到' }],
    comparison: null,
  };
  expect(readingEdits(defined, clear)).toEqual([]);
  const inline = new Map(fields).set('step-1.narration', 'ETA 就是船预计几点到。');
  expect(
    readingEdits(
      { opening: [{ term: '#1', role: 'term', gloss: '船预计几点到。' }], comparison: null },
      inline,
    ),
  ).toEqual([]);
  expect(
    readingEdits(
      defined,
      new Map(clear).set('step-1.narration', '先看 ETA。船预计几点到，一会儿再讲。'),
    ),
  ).toHaveLength(1);
});

it('compares item identities even when the counts agree and anchors what the reviewer attributes to the lesson', () => {
  const edit = readingEdits(reading, fields).find((e) => e.quote === reading.comparison!.quote);
  expect(edit?.instruction).toContain('乙');
  expect(readingIssues(reading, fields)).toEqual([]);
  expect(
    readingIssues({ ...reading, comparison: { ...reading.comparison!, claimed: ['乙'] } }, fields),
  ).not.toEqual([]);
  const good = {
    ...reading.comparison!,
    quote: '第二份多了乙',
    claimed: ['乙'],
    compared: ['甲', '乙', '丁'],
  };
  const revised = new Map(fields).set('step-2.caption', good.quote);
  expect(
    readingEdits({ opening: [], comparison: { ...good, scope: 'examples' } }, revised),
  ).toEqual([]);
  expect(readingEdits({ opening: [], comparison: good }, revised)).toHaveLength(1);
  const scalar = {
    ...good,
    quote: '先抄是周一，后抄是周五。',
    baseline: ['周一'],
    compared: ['周五'],
    claimed: ['周一', '周五'],
  };
  expect(
    readingEdits({ opening: [], comparison: scalar }, new Map([['step-2.caption', scalar.quote]])),
  ).toEqual([]);
});

it('sends a draft back for revision when the reviewer endorses a wrong item or leaves first-use terms unexplained', async () => {
  const draft = {
    title: '比较清单',
    objectives: ['认出多出的项目'],
    practice: [],
    steps: [
      { title: '核对两项来源', body: '先核对两份清单。', narration: opening, sourceNumbers: [] },
      { title: '比较', body: line, narration: '说出多出的那一项。', sourceNumbers: [] },
    ],
  };
  const answer = {
    reading: { ...reading, comparison: { ...reading.comparison!, field: 'step-2.body' } },
    delivery: { condition: null, spoken: [[], []] },
    timeCheck: null,
    checks: [],
    edits: [],
  };
  const fake = new FakeLLM({ 'lesson.audit': [{ content: JSON.stringify(answer) }] });
  const result = await auditLesson(
    {
      role: '收件',
      skill: '核对清单',
      feedback: null,
      criteria: [],
      requirements: [],
      passages: [],
    },
    draft,
    { evalRunId: 'unit', recordCall: () => {} },
    undefined,
    createModelAdapter(fake, 'fake').generateStructured,
  );
  expect(result.output.edits.map((edit) => edit.quote)).toEqual([
    opening,
    reading.comparison!.quote,
  ]);
});

it.each([
  [2, 1, true],
  [1, 1, false],
  [1, 3, false],
] as const)('normalizes only a complete audit permutation %s, %s', async (a, b, valid) => {
  const draft = {
    title: '比较清单',
    objectives: ['核对来源', '比较条目'],
    practice: [],
    steps: ['先核对清单。', '再比较条目。'].map((body) => ({
      title: '核对',
      body,
      narration: body,
      sourceNumbers: [],
    })),
  };
  const answer = {
    reading: { opening: [], comparison: null },
    delivery: { condition: null, spoken: [[], []] },
    timeCheck: null,
    checks: [a, b].map((criterion) => ({
      criterion,
      task: 'step-' + criterion,
      evidence: '证据' + criterion,
    })),
    edits: [],
  };
  const response = { content: JSON.stringify(answer) };
  const fake = new FakeLLM({ 'lesson.audit': [response, response] });
  const review = auditLesson(
    {
      role: '资料编辑',
      skill: '检查',
      feedback: null,
      criteria: draft.objectives,
      requirements: [],
      passages: [],
    },
    draft,
    { evalRunId: 'unit', recordCall: () => {} },
    undefined,
    createModelAdapter(fake, 'fake').generateStructured,
  );
  if (!valid) {
    await expect(review).rejects.toMatchObject({ code: 'invalid_schema' });
    return;
  }
  const result = await review;
  expect(result.attempt).toBe(1);
  expect(result.output.checks.map((c) => [c.criterion, c.evidence])).toEqual([
    [1, '证据1'],
    [2, '证据2'],
  ]);
});

it('distinguishes conditional statements from a claim about an extra member of a set', () => {
  const compare = (quote: string, claim: string) =>
    readingEdits(
      {
        opening: [],
        comparison: {
          field: 'step-1.body',
          quote,
          baseline: [],
          compared: ['乙'],
          claimed: [claim],
          scope: 'all',
        },
      },
      new Map([['step-1.body', quote]]),
    );
  for (const line of [
    '只靠本地标记，打开后不会新增条目。',
    '别只看总数，还要核对原始记录。',
    '别只看总数，单独计算后金额只剩12。',
    '仅凭一次观察，无法证明用户会再次购买。',
    '比较两套流程，重试时不应再新增一条报名。',
    '只要人数不少于两人，活动就能开展。',
  ]) {
    expect(compare(line, line), line).toEqual([]);
  }
  for (const line of [
    '丙只在第二份名单中出现。',
    '更改后只剩丙。',
    '别只看总数，第二份独有丙。',
    '相比上一批多出丙。',
    '仅第二版保留丙。',
    '未新增甲，但新增了丙。',
    '另一版独有丙。',
    '漏掉了丙。',
  ]) {
    expect(compare(line, '丙'), line).toHaveLength(1);
  }
});

it('keeps both instructions but requests one correction when all missing terms are in the quoted sentence', async () => {
  const quote = opening.split('。')[0] + '。';
  const draft = {
    title: '船期核验',
    objectives: ['说明到港时间'],
    practice: [],
    steps: [
      { title: '确认时间', narration: opening, body: '先查船期。', sourceNumbers: [] },
      { title: '估计余量', narration: '再查时间。', body: '核对计划。', sourceNumbers: [] },
    ],
  };
  const old = {
    delivery: {
      condition: null,
      spoken: [
        [
          { term: 'ETA', gloss: null },
          { term: 'slack', gloss: null },
        ],
        [],
      ],
    },
    checks: [],
    reading: { ...reading, comparison: null },
    edits: [
      {
        field: 'step-1.narration',
        severity: 'clarity',
        quote,
        instruction: '解释两个时间量的区别。',
        verify: '能在图上指出两个时刻。',
      },
    ],
    timeCheck: null,
  };
  const fake = new FakeLLM({ 'lesson.audit': [{ content: JSON.stringify(old) }] });
  const r = await auditLesson(
    { role: '核验', skill: '估算', criteria: [], feedback: null, passages: [], requirements: [] },
    draft,
    { evalRunId: 'unit', recordCall: () => {} },
    undefined,
    createModelAdapter(fake, 'fake').generateStructured,
  );
  expect(r.output.edits).toHaveLength(1);
  expect(r.output.edits[0]).toMatchObject({
    severity: 'clarity',
    quote,
    verify: old.edits[0]!.verify,
  });
  expect(r.output.edits[0]!.instruction).toContain('ETA、slack');
  expect(r.output.edits[0]!.instruction).toContain(old.edits[0]!.instruction);
});
