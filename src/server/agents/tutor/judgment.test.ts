import { expect, it } from 'vitest';
import { createModelAdapter } from '../../ai/model';
import { FakeLLM } from '../../ai/fake';
import { planJudgment } from './judgment';
import { auditLesson, type LessonMaterials } from './index';

const materials: LessonMaterials = {
  role: '示范岗位',
  skill: '判断未知',
  criteria: ['识别还需核实的事实'],
  learnerGoal: '今天我只想听讲解。',
  exercise: '请列出待确认项。',
  requirements: [],
  passages: [],
  feedback: null,
};
const observation = {
  studyMode: 'observe',
  visualExperiment: null,
  timeFocus: null,
  learnerQuote: '只想听讲解',
  judgment: '哪些证据仍然缺少？',
  demonstration: '逐项说明哪些信息已有出处。',
  reason: '学员希望看示范。',
  variation: null,
};
const ctx = { evalRunId: 'unit', recordCall: () => {} };
it('checks a stated preference against the learner’s own words and disallows a variation in observation mode', async () => {
  for (const proposal of [
    { ...observation, learnerQuote: '请列出待确认项。' },
    {
      ...observation,
      variation: { changedEvidence: '证据来源有冲突。', differentDecision: '需要核实原件。' },
    },
  ]) {
    const fake = new FakeLLM({
      'lesson.plan': [proposal, proposal].map((item) => ({ content: JSON.stringify(item) })),
    });
    await expect(
      planJudgment(materials, ctx, undefined, createModelAdapter(fake, 'fake').generateStructured),
    ).rejects.toMatchObject({ code: 'invalid_schema' });
  }
  const fake = new FakeLLM({ 'lesson.plan': [{ content: JSON.stringify(observation) }] });
  expect(
    (
      await planJudgment(
        materials,
        ctx,
        undefined,
        createModelAdapter(fake, 'fake').generateStructured,
      )
    ).output,
  ).toEqual(observation);
});

it('requires separate statistical and progression findings anchored to the actual draft', async () => {
  const current = {
    title: '分别阅读两组统计数',
    objectives: ['判断还要查哪条记录'],
    practice: [
      {
        kind: 'short_answer' as const,
        prompt: '查哪一项？',
        answer: '查原件。',
        explanation: '需要依据。',
      },
    ],
    steps: [
      '把耗时从小到大排到百分之九十五的位置，读出的值叫 P95。两组 P95 之差等于每次等待。',
      '需要查同一笔记录。',
    ].map((narration) => ({
      title: '对照',
      body: '先看分位数。',
      narration,
      sourceNumbers: [],
    })),
  };
  const scoped = {
    ...materials,
    sequence: {
      previous: {
        title: '读单据',
        exercise: '定位出处',
        lesson: { id: 'previous', teaching: [], questions: [] },
      },
    },
  };
  const base = {
    delivery: { condition: null, spoken: null },
    reading: {
      opening: [{ term: 'P95', role: 'term', gloss: '把耗时从小到大排到百分之九十五的位置' }],
      comparison: null,
    },
    timeCheck: null,
    checks: [{ criterion: 1, task: 'step-1', evidence: '有明确数字。' }],
    edits: [{ quote: current.steps[0]!.narration, instruction: '分别说明两组观测。' }],
  };
  const statistics = {
    kind: 'statistics',
    field: 'step-1.narration',
    conclusion: 'revise',
    reason: '缺少配对记录。',
  };
  const population = {
    kind: 'population',
    field: 'step-2.narration',
    conclusion: 'supported',
    reason: '需要配对记录。',
  };
  const progression = {
    kind: 'progression',
    field: 'step-2.narration',
    conclusion: 'supported',
    reason: '本节引入配对。',
  };
  const run = (result: object) =>
    auditLesson(
      scoped,
      current,
      ctx,
      undefined,
      createModelAdapter(
        new FakeLLM({
          'lesson.audit': [result, result].map((value) => ({ content: JSON.stringify(value) })),
        }),
        'fake',
      ).generateStructured,
    );
  for (const invalid of [
    { ...base, reviews: [statistics] },
    { ...base, reviews: [statistics, population, statistics] },
    { ...base, reviews: [statistics, population, { ...progression, field: 'step-8.body' }] },
    { ...base, reviews: [statistics, population, { ...progression, field: 'question-1.prompt' }] },
    { ...base, reviews: [statistics, population, progression], edits: [] },
    { ...base, reviews: [{ ...statistics, field: 'step-2.narration' }, population, progression] },
  ])
    await expect(run(invalid)).rejects.toMatchObject({ code: 'invalid_schema' });
  expect(
    (await run({ ...base, reviews: [statistics, population, progression] })).output.edits,
  ).toEqual(base.edits);
});

it('anchors a temporal conclusion to visible teaching and requires an actionable edit for an unsupported inference', async () => {
  const draft = {
    title: '名册更新',
    objectives: ['决定是否放出候补席位。'],
    practice: [],
    steps: ['名单还没有新增名字。', '这批申请仍可被审核员批准。'].map((narration) => ({
      title: '看名册',
      body: '要核对这批申请的撤回回执。',
      narration,
      sourceNumbers: [],
    })),
  };
  const check = {
    eventAfter: { coverage: 'explained', line: 'step-2.narration/1' },
    visibleAfter: { coverage: 'irrelevant', line: null },
    observation: { field: 'step-1.narration', reading: '截止时名单上还没有名字。' },
    later: { field: 'step-2.narration', reading: '仍可批准。' },
    decidingEvidence: { field: 'step-2.body', reading: '回执是否覆盖这批申请。' },
    verdict: 'supported',
  };
  const audit = {
    checks: [{ criterion: 1, task: 'step-1', evidence: '观察名单。' }],
    edits: [],
    delivery: { condition: null, spoken: null },
    reading: { opening: [], comparison: null },
    timeCheck: check,
  };
  const run = (value: unknown, focus: string | null) =>
    auditLesson(
      materials,
      draft,
      ctx,
      undefined,
      createModelAdapter(
        new FakeLLM({
          'lesson.audit': [value, value].map((v) => ({ content: JSON.stringify(v) })),
        }),
        'fake',
      ).generateStructured,
      undefined,
      focus,
    );
  const focus = '观察后还能否分配同一席位？';
  for (const invalid of [
    null,
    { ...check, verdict: 'revise' },
    { ...check, eventAfter: { coverage: 'missing', line: null } },
    { ...check, eventAfter: { coverage: 'explained', line: 'step-9.narration/1' } },
    { ...check, eventAfter: { coverage: 'explained', line: 'step-2.body/1' } },
    { ...check, eventAfter: { coverage: 'irrelevant', line: null } },
    { ...check, later: { ...check.later, field: 'step-2.body' } },
    { ...check, observation: { ...check.observation, field: 'objective-1' } },
    { ...check, decidingEvidence: { ...check.decidingEvidence, field: 'step-9.body' } },
  ]) {
    await expect(run({ ...audit, timeCheck: invalid }, focus)).rejects.toMatchObject({
      code: 'invalid_schema',
    });
  }
  expect((await run(audit, focus)).output.timeCheck).toEqual(check);
  const revise = {
    ...audit,
    timeCheck: { ...check, verdict: 'revise' },
    edits: [{ quote: draft.steps[0]!.narration, instruction: '交代查的是哪一版名册。' }],
  };
  expect((await run(revise, focus)).output.edits).toEqual(revise.edits);
  expect((await run({ ...audit, timeCheck: null }, null)).output.timeCheck).toBeNull();
});
