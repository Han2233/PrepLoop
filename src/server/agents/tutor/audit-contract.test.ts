import { expect, it } from 'vitest';
import { z } from 'zod';
import { auditLesson } from './index';
import { linkedEdits } from './audit-links';
import { createModelAdapter } from '../../ai/model';
import { FakeLLM } from '../../ai/fake';
import { lessonAuditSchema, type LessonDraft } from './schema';

const data = {
  role: '业务',
  skill: '理解反馈',
  criteria: ['分清证据和推测'],
  requirements: [],
  passages: [],
  feedback: null,
};
const draft: LessonDraft = {
  title: '记录反馈',
  objectives: data.criteria,
  steps: ['一半的受访者选择了甲。', '这一定是所有人都会选的。'].map((body) => ({
    title: '确认',
    body,
    narration: body,
    sourceNumbers: [],
  })),
  practice: [
    {
      kind: 'short_answer',
      prompt: '大家都选甲吗？',
      answer: '不能判断。',
      explanation: '受访者只是其中一部分。',
    },
  ],
};
const line = 'step-2.body/1';
const edit = {
  line,
  related: ['step-2.narration/1', 'question-1.explanation'],
  criteria: [1],
  impact: 'wrong',
  instruction: '只说明被调查人群的选择。',
  verify: '未参加者可有不同选择，不能推断全部受众。',
};
const prior = [{ quote: '上一稿中未区分人群。', instruction: '区分两个人群。' }];

async function contract(mode: 'tightened' | 'grouped', usePrior = false, replies?: unknown[]) {
  let schema!: z.ZodType;
  let example!: unknown;
  const fake = new FakeLLM(
    replies && {
      'lesson.audit': replies.map((response) => ({ content: JSON.stringify(response) })),
    },
  );
  const generate = createModelAdapter(fake, 'fake').generateStructured;
  const result = await auditLesson(
    { ...data, sequence: { next: { title: '对照', exercise: '对照两组反馈。' } } },
    draft,
    { evalRunId: 'unit', recordCall: () => {} },
    undefined,
    (input) => {
      schema = input.schema;
      example = input.example;
      return generate(input);
    },
    usePrior ? prior : undefined,
    usePrior ? '核对结果能否在观察后改变。' : undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    mode,
  );
  const sample = z.record(z.string(), z.unknown()).parse(example);
  return { schema, sample, result };
}
it.each(['tightened', 'grouped'] as const)(
  'advertises the same required fields as the %s validator',
  async (mode) => {
    const { schema, sample, result } = await contract(mode, true);
    expect(result.promptRef).toContain('.' + mode + '@');
    const json = z.toJSONSchema(schema, { io: 'input' });
    expect(json.required).toEqual(
      expect.arrayContaining(['moreIssues', 'reviews', 'rechecks', 'timeCheck']),
    );
    expect(json.properties?.rechecks).toMatchObject({ minItems: 1, maxItems: 1 });
    expect(json.properties?.reviews).toMatchObject({ minItems: 1, maxItems: 1 });
    expect(json.properties?.timeCheck).toMatchObject({ type: 'object' });
    expect(json.properties?.edits).toMatchObject({
      items: { required: expect.arrayContaining(['verify', 'related', 'impact', 'criteria']) },
    });
    for (const change of [
      { moreIssues: undefined },
      { reviews: [] },
      { rechecks: [] },
      { timeCheck: null },
    ])
      expect(schema.safeParse({ ...sample, ...change }).success).toBe(false);
  },
);
it('assembles grouped issues from one immutable source, including oral and exercise dependencies', async () => {
  const { schema, sample } = await contract('grouped');
  const report = schema.parse({ ...sample, edits: [edit] });
  expect(report).toMatchObject({
    edits: [
      {
        field: 'step-2.body',
        quote: draft.steps[1]!.body,
        severity: 'critical',
        verify: edit.verify,
      },
    ],
  });
  const { edits } = lessonAuditSchema.parse(report);
  expect(linkedEdits(draft, edits)?.map((e) => e.quote)).toEqual([
    draft.steps[1]!.body,
    draft.steps[1]!.narration,
    draft.practice[0]!.explanation,
  ]);
  for (const change of [
    { line: 'step-1.body/99' },
    { line: '__proto__' },
    { related: [line] },
    { related: ['unknown'] },
    { related: undefined },
    { verify: undefined },
    { quote: '自填引文' },
  ])
    expect(schema.safeParse({ ...sample, edits: [{ ...edit, ...change }] }).success).toBe(false);
  expect(schema.safeParse({ ...sample, edits: [edit, edit] }).success).toBe(false);
});
it('keeps semantic cross-checks after reconstructing a grouped answer', async () => {
  const { schema, sample } = await contract('grouped', true);
  const open = { prior: 1, outcome: 'open', line, reason: '仍在误推。', edit: 1 };
  const report = { ...sample, edits: [edit], rechecks: [open] };
  expect(schema.safeParse(report).success).toBe(true);
  expect(schema.parse({ ...report, rechecks: [{ ...open, line: null }] })).toMatchObject({
    rechecks: [open],
  });
  for (const change of [
    { edits: [] },
    { rechecks: [{ ...open, edit: 2 }] },
    { rechecks: [{ ...open, line: 'step-1.body/1' }] },
    { edits: [{ ...edit, impact: 'style' }] },
    { checks: [{ criterion: 1, task: 'step-9', evidence: '另一步。' }] },
    {
      checks: [{ criterion: 1, task: null, evidence: '未教。' }],
      edits: [{ ...edit, criteria: [] }],
    },
    {
      reviews: [
        {
          kind: 'progression',
          field: 'step-1.narration',
          conclusion: 'revise',
          reason: '没有对应的意见。',
        },
      ],
    },
    { delivery: { condition: null, spoken: [[{ term: '受访者', gloss: null }], []] } },
  ])
    expect(schema.safeParse({ ...report, ...change }).success).toBe(false);
});

it('retries the missing group on the real tutor contract and restores the same finding', async () => {
  const { sample } = await contract('grouped');
  const answer = { ...sample, edits: [{ ...edit, verify: undefined, related: undefined }] };
  const patch = { verify: edit.verify, related: edit.related };
  const { result } = await contract('grouped', false, [answer, patch]);
  expect(result.attempt).toBe(2);
  expect(result.promptRef).toContain('.grouped.group-retry');
  expect(result.output.edits).toEqual([
    {
      ...patch,
      impact: edit.impact,
      criteria: edit.criteria,
      instruction: edit.instruction,
      field: 'step-2.body',
      quote: draft.steps[1]!.body,
      severity: 'critical',
    },
  ]);
  await expect(
    contract('grouped', false, [answer, { ...patch, related: ['other'] }]),
  ).rejects.toMatchObject({ code: 'invalid_schema' });
});

it.each(['tightened', 'grouped'] as const)(
  'allows independent findings on a shared sentence but not duplicated links in %s',
  async (mode) => {
    const { schema, sample } = await contract(mode);
    const located =
      mode === 'grouped'
        ? edit
        : {
            field: 'step-2.body',
            quote: '@' + line,
            related: ['step-2.narration/1'],
            severity: 'critical',
            impact: edit.impact,
            instruction: edit.instruction,
            verify: edit.verify,
            criteria: [1],
          };
    expect(
      schema.safeParse({
        ...sample,
        edits: [located, { ...located, instruction: '区分当前意见和未来意向。' }],
      }).success,
    ).toBe(true);
    expect(schema.safeParse({ ...sample, edits: [located, located] }).success).toBe(false);
    for (const related of [[line], ['step-2.narration/1', 'step-2.narration/1']]) {
      const parsed = schema.safeParse({ ...sample, edits: [{ ...located, related }] });
      expect(parsed.error?.issues[0]).toMatchObject({
        path: ['edits', 0, 'related'],
        params: { rule: 'duplicate_reference' },
      });
    }
  },
);
