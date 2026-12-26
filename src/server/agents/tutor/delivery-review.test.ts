import { expect, it } from 'vitest';
import { currentLessonAuditSchema, lessonAuditSchema } from './schema';
import { deliveryReviewSchema, deliveryReviewIssues } from './delivery-review';

const fields = new Map([
  ['step-1.body', '预约邮件、现场登记任有一种即可领证，但两者都要核对姓名。'],
  ['step-1.narration', '先核对姓名，再看凭条。凭条就是登记时交给来访者的纸条。'],
  ['step-2.caption', '缺任意一种都不能领证。'],
  ['step-2.narration', '登记时交给来访者的纸条可以在窗口出示。'],
]);
const condition = {
  basis: { field: 'step-1.body', quote: '预约邮件、现场登记任有一种即可领证' },
  restatement: { field: 'step-2.caption', quote: '缺任意一种都不能领证' },
  case: '姓名已核对，有预约邮件，没有现场登记。',
  action: '发证',
  fromBasis: 'allow',
  fromRestatement: 'hold',
} as const;
const spoken = { term: '凭条', gloss: '登记时交给来访者的纸条' };
const review = { condition, spoken };
const edit = { quote: '缺任意一种都不能领证', instruction: '说明同一项凭据可由两种方式之一提供。' };

it('requires a cited edit when the same case changes outcome across teaching surfaces', () => {
  expect(deliveryReviewIssues(review, fields, new Map(), [])).not.toEqual([]);
  expect(deliveryReviewIssues(review, fields, new Map(), [edit])).toEqual([]);
  expect(
    deliveryReviewIssues(review, fields, new Map(), [{ ...edit, quote: '先核对姓名' }]),
  ).not.toEqual([]);
  expect(
    deliveryReviewIssues(
      { ...review, condition: { ...condition, restatement: condition.basis } },
      fields,
      new Map(),
      [edit],
    ),
  ).not.toEqual([]);
  expect(
    deliveryReviewIssues(
      { ...review, condition: { ...condition, basis: { field: 'exercise', quote: '只需邮件' } } },
      fields,
      new Map([['exercise', '只需邮件']]),
      [edit],
    ),
  ).toEqual([]);
  expect(
    deliveryReviewIssues(
      {
        ...review,
        condition: {
          ...condition,
          restatement: { field: 'step-2.caption', quote: '编出来的原话' },
        },
      },
      fields,
      new Map(),
      [edit],
    ),
  ).not.toEqual([]);
});
it('checks the first spoken use without borrowing a later definition or requiring a jargon example', () => {
  const noCondition = { condition: null, spoken };
  expect(deliveryReviewIssues(noCondition, fields, new Map(), [])).toEqual([]);
  const late = new Map(fields).set(
    'step-1.narration',
    '先看凭条。大厅正在开门。去把灯打开。凭条就是登记时交给来访者的纸条。',
  );
  expect(deliveryReviewIssues(noCondition, late, new Map(), [])).not.toEqual([]);
  expect(
    deliveryReviewIssues(
      { ...noCondition, spoken: { ...spoken, gloss: '可以在窗口出示' } },
      fields,
      new Map(),
      [],
    ),
  ).not.toEqual([]);
  expect(
    deliveryReviewIssues(
      { ...noCondition, spoken: { ...spoken, gloss: null } },
      fields,
      new Map(),
      [edit],
    ),
  ).not.toEqual([]);
  expect(
    deliveryReviewIssues(
      { ...noCondition, spoken: { ...spoken, gloss: null } },
      fields,
      new Map(),
      [{ ...edit, quote: '再看凭条' }],
    ),
  ).toEqual([]);
  expect(deliveryReviewIssues({ condition: null, spoken: null }, fields, new Map(), [])).toEqual(
    [],
  );
  const spanning = { term: '凭条。凭条', gloss: null };
  expect(
    deliveryReviewIssues({ condition: null, spoken: spanning }, fields, new Map(), [
      { ...edit, quote: spanning.term },
    ]),
  ).not.toEqual([]);
  expect(deliveryReviewSchema.safeParse({}).success).toBe(false);
});

it('reads audits saved before delivery reviews while requiring a decision on both checks for newly generated audits', () => {
  const old = { checks: [], edits: [], timeCheck: null };
  expect(lessonAuditSchema.safeParse(old).success).toBe(true);
  expect(currentLessonAuditSchema.safeParse(old).success).toBe(false);
  expect(
    currentLessonAuditSchema.safeParse({
      ...old,
      delivery: { condition: null, spoken: null },
      reading: { opening: [], comparison: null },
    }).success,
  ).toBe(true);
});

it('checks every step and each action term against its first spoken use', () => {
  const second = new Map(fields).set('step-2.narration', '按回执办理，取回原件。');
  const items = [[spoken], [{ term: '回执', gloss: null }]];
  const parsed = deliveryReviewSchema.parse({ condition: null, spoken: items });
  expect(deliveryReviewIssues(parsed, second, new Map(), [])).not.toEqual([]);
  const response = [{ quote: '按回执办理' }];
  expect(deliveryReviewIssues(parsed, second, new Map(), response)).toEqual([]);
  for (const wrong of [items.slice(0, 1), items.toReversed(), [[spoken, spoken], []]]) {
    expect(
      deliveryReviewIssues({ ...parsed, spoken: wrong }, second, new Map(), response),
    ).not.toEqual([]);
  }
});

it('repairs only a single misplaced explanation and revalidates the entire audit', async () => {
  const { auditLesson } = await import('./index');
  const { createModelAdapter } = await import('../../ai/model');
  const { FakeLLM } = await import('../../ai/fake');
  const draft = {
    title: '核对材料',
    objectives: ['判断凭据是否齐全'],
    practice: [],
    steps: [1, 2].map((i) => ({
      title: '核验',
      body: '核对凭据。',
      narration: fields.get('step-' + i + '.narration')!,
      sourceNumbers: [],
    })),
  };
  const old = {
    delivery: { condition: null, spoken: [[{ ...spoken, gloss: '不存在的解释' }], []] },
    checks: [],
    reading: { opening: [], comparison: null },
    edits: [],
    timeCheck: null,
  };
  for (const [term, value] of [
    [spoken.term, spoken.gloss],
    ['另一个术语', spoken.gloss],
    [spoken.term, '可以在窗口出示'],
    [spoken.term, null],
  ]) {
    const fake = new FakeLLM({
      'lesson.audit': [
        { content: JSON.stringify(old) },
        { content: JSON.stringify({ term, value }) },
      ],
    });
    const kinds: string[] = [];
    const trial = auditLesson(
      {
        role: '资料员',
        skill: '核验',
        criteria: [],
        feedback: null,
        passages: [],
        requirements: [],
      },
      draft,
      { evalRunId: 'unit', recordCall: () => {}, onLessonIssue: (kind) => kinds.push(kind) },
      undefined,
      createModelAdapter(fake, 'fake').generateStructured,
    );
    if (term === spoken.term && value === spoken.gloss)
      await expect(trial).resolves.toMatchObject({
        output: { ...old, delivery: { condition: null, spoken: [[spoken], []] } },
      });
    else await expect(trial).rejects.toMatchObject({ code: 'invalid_schema' });
    expect(kinds[0]).toBe('field');
  }
});

it('resolves literal spoken line ids and duplicate identical locations without inferring missing checks', async () => {
  const { anchoredSpoken } = await import('./delivery-review');
  const narrations = [
    '先看凭条。凭条是登记时发给来访者的纸条。',
    '现场登记时发给来访者的纸条可以当凭条。',
  ];
  const lines = {
    'step-1.narration/1': '先看凭条。',
    'step-1.narration/2': '凭条是登记时发给来访者的纸条。',
    'step-2.narration/1': narrations[1]!,
    'step-1.body/1': '正文解释。',
  };
  const row = { term: '凭条', gloss: '@step-1.narration/2' };
  const exact = { term: row.term, gloss: lines['step-1.narration/2'] };
  expect(anchoredSpoken([[row], [exact]], narrations, lines)).toEqual([[exact], []]);
  const original = new Map([
    ['step-1.narration', narrations[0]!],
    ['step-2.narration', narrations[1]!],
  ]);
  for (const input of [
    [[{ ...row, gloss: '@step-1.body/1' }], []],
    [[{ ...row, gloss: '@step-2.narration/1' }], []],
    [[row], [{ ...row, gloss: null }]],
    [[row]],
  ])
    expect(
      deliveryReviewIssues(
        { condition: null, spoken: anchoredSpoken(input, narrations, lines) },
        original,
        new Map(),
        [],
      ),
    ).not.toEqual([]);
});
