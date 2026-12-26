import { expect, it } from 'vitest';
import { counters, lessonDiagnostics } from './diagnostics';
import { lessonProgressSchema } from './index';
it('links raw and applied severities to lesson lines without exporting learner text', () => {
  const call = {
    invocationId: 'aa513a03-b7d0-4bec-9472-402996cf2720',
    attempt: 1,
    promptRef: 'test@1',
    responseModel: null,
    requestedModel: 'fake',
  };
  const body = '只有私人报表里录入过这句话。';
  const initial = {
    call,
    output: {
      title: '报告',
      objectives: ['从报表查证'],
      practice: [],
      steps: [1, 2].map((n) => ({
        title: '课' + n,
        narration: '比对报表。',
        body,
        sourceNumbers: [],
      })),
    },
  };
  const audit = {
    call,
    output: {
      checks: [],
      edits: [
        {
          quote: body,
          field: 'step-1.body',
          instruction: '个人笔记',
          impact: 'wrong',
          severity: 'critical',
          related: ['step-2.body/1'],
        },
      ],
    },
    assessments: [{ rule: 'impact', raw: 'polish', criteria: [1] }],
  };
  const state = lessonProgressSchema.parse({
    initial,
    audit,
    revisions: [{ draft: initial, audit }],
  });
  const data = lessonDiagnostics(state, counters.parse({}));
  expect(data.rounds?.[1]?.issues?.[0]).toMatchObject({
    source: 'unchanged',
    raw: 'polish',
    severity: 'critical',
    impact: 'wrong',
    criteria: [1],
    rule: 'impact',
    locations: ['step-1.body/1'],
    previouslyPresent: true,
  });
  expect(JSON.stringify(data)).not.toMatch(/私人报表|个人笔记|比对报表/);
});
