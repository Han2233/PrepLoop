import { expect, it } from 'vitest';
import { recheckIssue, targetLines, retainedChecks } from './audit-links';
import type { LessonAudit } from './schema';

const prior = [{ quote: '先问所有用户。', instruction: '限定受访者范围。' }];
const line = 'step-1.body/1';
const current = targetLines({
  title: '选择受访者',
  objectives: [],
  steps: [
    { title: '样本', body: '先问最近使用过的人。', narration: '核对使用时间。', sourceNumbers: [] },
  ],
  practice: [],
});
const row = {
  prior: 1,
  outcome: 'resolved' as const,
  line,
  reason: '已限定有实际使用经历。',
  edit: null,
};
const check = (rows: LessonAudit['rechecks'], edits: LessonAudit['edits'] = []) =>
  recheckIssue({ checks: [], edits, rechecks: rows }, prior, current);

it('requires an explicit prior result and a current anchor, even when the old quote is gone', () => {
  expect(check([])).toBe(true);
  expect(check([row])).toBe(false);
  expect(check([{ ...row, line: 'step-1.body/2' }])).toBe(true);
  expect(check([{ ...row, prior: 2 }])).toBe(true);
  expect(check([{ ...row, outcome: 'removed', line: null }])).toBe(false);
  expect(
    recheckIssue(
      { checks: [], edits: [], rechecks: [{ ...row, outcome: 'removed', line: null }] },
      prior,
      { [line]: prior[0]!.quote },
    ),
  ).toBe(true);
});
it('never turns an open or uncertain issue into a style note', () => {
  for (const outcome of ['open', 'uncertain'] as const) {
    const issue = { ...row, outcome, edit: 1 };
    expect(check([issue])).toBe(true);
    expect(check([issue], [{ ...prior[0]!, severity: 'polish' }])).toBe(true);
    expect(check([issue], [{ ...prior[0]!, severity: 'critical' }])).toBe(false);
  }
});

it('rejects a claim of deletion when the original still spans two sentences or sits in a title', () => {
  for (const quote of ['第一句。第二句。', '原标题']) {
    const result = {
      checks: [],
      edits: [],
      rechecks: [{ ...row, outcome: 'removed' as const, line: null }],
    };
    expect(
      recheckIssue(result, [{ quote, instruction: '检查说法。' }], current, [
        '第一句。第二句。',
        '原标题',
      ]),
    ).toBe(true);
  }
});

it('keeps both the accepted condition and its earlier counterexample for a second revision', () => {
  const edits = [{ ...prior[0]!, verify: '如果受访者从没用过产品，不能判断复购。' }];
  const checks = [row, { ...row, prior: 2, outcome: 'open' as const, edit: 1 }];
  expect(retainedChecks(edits, checks)).toEqual([
    { verify: edits[0]!.verify, reason: row.reason, line },
  ]);
  expect(retainedChecks(edits, undefined)).toEqual([]);
});
