import { expect, it, vi } from 'vitest';
import { FakeLLM } from '../../ai/fake';
import { createModelAdapter } from '../../ai/model';
import { loadRoleConfig } from '../../content/load-role-config';
import { runReview, type ReviewInput } from './index';

const base = await loadRoleConfig('backend');
const skillId = base.skills[0]!.topics[0]!.skillId;
const role = {
  ...base,
  criteria: ['列出满足条件的条目', '说明如何核对', '设计图标'].map((description, index) => ({
    skillId,
    criterionId: skillId + '.check' + (index + 1),
    description,
  })),
};
const material = '保留启用且未到期的条目，过期条目不展示。';
const question = '看材料给出筛选办法，并说明如何核对。';
const answer = '保留全部已启用项，也保留今天刚停用的条目。我会和原始清单逐一核对。';
const input: ReviewInput = {
  roleId: role.roleId,
  roleConfigVersion: role.version,
  rubricVersion: role.rubricVersion,
  qaItemId: 'sample',
  revisionId: 'r',
  resume: { id: 'resume', text: '个人资料' },
  jobDescription: null,
  questionMaterial: material,
  skillIds: [skillId],
  questionUtteranceIds: ['q'],
  answerUtteranceIds: ['a'],
  utterances: [
    { revisionId: 'r', utteranceId: 'q', speakerRole: 'interviewer', text: question },
    { revisionId: 'r', utteranceId: 'a', speakerRole: 'candidate', text: answer },
  ],
};
const boundary = {
  observable: [],
  unknown: null,
  requirements: [
    {
      criterionIndex: 1,
      source: 'material',
      quote: '保留启用且未到期的条目',
      accepts: '逐项核对两个条件',
    },
    { criterionIndex: 2, source: 'question', quote: '说明如何核对', accepts: '说明校验步骤' },
    { criterionIndex: 3, source: 'material', quote: '说明如何核对', accepts: '来源错误' },
  ],
};
function problem(quote: string, premise: string, result: string) {
  return {
    requirementId: 1,
    skillId,
    criterionId: role.criteria[0]!.criterionId,
    issueType: 'knowledge_gap',
    claim: result,
    mistakenQuote: quote,
    demonstration: { premise, steps: '按条件逐条检验', result },
    evidence: [{ utteranceId: 'a', quote }],
    passageIds: [],
    suggestion: '验证每条记录都符合要求。',
  };
}
const first = problem('保留全部已启用项', '启用但过期', '会保留过期的条目');
const second = problem('也保留今天刚停用的条目', '今天停用', '会保留已停用的条目');
const correct = {
  requirementId: 2,
  skillId,
  criterionId: role.criteria[1]!.criterionId,
  issueType: null,
  claim: '核对来源',
  evidence: [{ utteranceId: 'a', quote: '和原始清单逐一核对' }],
  passageIds: [],
  suggestion: null,
};
const keep = (draftId: number) => ({
  draftId,
  verdict: 'keep',
  reason: '据原话可复算',
  replay: '单项不符合就须排除。',
  evidenceCheck: { relation: 'supported', materialQuote: '保留启用且未到期的条目' },
});
const json = (value: unknown) => ({ content: JSON.stringify(value) });
function trial(approved = [1, 2]) {
  const fake = new FakeLLM({
    'review.verify': [
      json(boundary),
      json({ confirmedRequirements: approved, decisions: [1, 2, 3, 4].map(keep) }),
    ],
    'review.generate': [
      json({ findings: [first, correct] }),
      json({ findings: [second, { ...first, criterionId: role.criteria[2]!.criterionId }] }),
    ],
  });
  const requests = vi.spyOn(fake, 'complete');
  const result = runReview(
    input,
    role,
    [],
    { evalRunId: 'unit', recordCall: vi.fn() },
    undefined,
    createModelAdapter(fake, 'fake').generateStructured,
    { checkMaterialEvidence: true, reviewScopeMode: 'match_material' },
  );
  return { requests, result };
}

it('finds a second independent counterexample against one criterion, preserving oral and material provenance', async () => {
  const { requests, result } = trial();
  const report = await result;
  const msgs = requests.mock.calls.map(([req]) => req.messages[0]!.content);
  expect(msgs).toHaveLength(4);
  expect(msgs[0]).not.toContain('个人资料');
  expect(msgs[0]).not.toContain(answer);
  expect(msgs[1]).not.toContain('设计图标');
  expect(msgs[2]).not.toContain(first.claim);
  expect(msgs[2]).not.toContain('个人资料');
  expect(msgs[3]).toContain(second.claim);
  expect(report.findings.map((f) => f.claim)).toEqual([first.claim, correct.claim, second.claim]);
  expect(report.verified[0]!.finding).toMatchObject({
    questionMaterialQuote: '保留启用且未到期的条目',
  });
  expect(report.verified[0]!.finding).not.toHaveProperty('questionUtteranceId');
  expect(report.verified[1]!.finding).toMatchObject({
    questionQuote: '说明如何核对',
    questionUtteranceId: 'q',
  });
  expect(report.verified[3]!.nextAction).toBeNull();
  if (report.status !== 'reviewed') throw new Error('Expected a review.');
  expect(report.coverage?.entries).toMatchObject([
    { draftId: 1, source: 'draft', outcome: 'kept' },
    { draftId: 2, source: 'draft', outcome: 'kept' },
    { draftId: 3, source: 'discovery', outcome: 'kept' },
    { draftId: 4, source: 'discovery', outcome: 'unmatched' },
  ]);
  expect(JSON.stringify(report.coverage)).not.toContain(first.claim);
  expect(JSON.stringify(report.coverage)).not.toContain('保留启用');
});

it('does not accept judgments that the verifier did not independently bind to the question', async () => {
  const report = await trial([2]).result;
  expect(report.findings.map((f) => f.claim)).toEqual([correct.claim]);
  expect(report.verified.every((f) => !f.nextAction)).toBe(true);
});

it('budgets reasoning and output for mapping multiple requirements and records the actual call profile', async () => {
  const { requests, result } = trial();
  const review = await result;
  const request = requests.mock.calls[0]![0];
  expect(request.params).toMatchObject({ reasoningEffort: 'low', maxTokens: 8192 });
  expect(review.calls[0]?.params).toEqual(request.params);
});

it('retains the successful parallel reader on retry, rechecks *all* verdict IDs and invalidates a changed strategy', async () => {
  let saved: unknown;
  const resume = async (fake: FakeLLM, discovery = true) =>
    runReview(
      input,
      role,
      [],
      { evalRunId: 'unit', recordCall: vi.fn() },
      undefined,
      createModelAdapter(fake, 'fake').generateStructured,
      {
        checkMaterialEvidence: true,
        reviewScopeMode: 'match_material',
        discovery,
        progress: {
          ownerId: 'owner',
          reviewId: 'review',
          model: 'fake',
          provider: 'fake',
          previous: saved,
          save: async (next) => {
            saved = next;
          },
        },
      },
    );
  const interrupted = new FakeLLM({
    'review.verify': [json(boundary)],
    'review.generate': [json({ findings: [first] }), { fail: true }, { fail: true }],
  });
  await expect(resume(interrupted)).rejects.toThrow();
  expect(saved).toMatchObject({ draft: { output: { findings: [first] } } });
  const decisions = { confirmedRequirements: [1], decisions: [keep(1), keep(2)] };
  const restarted = new FakeLLM({
    'review.generate': [json({ findings: [second] })],
    'review.verify': [json(decisions)],
  });
  const calls = vi.spyOn(restarted, 'complete');
  expect((await resume(restarted)).findings.map((f) => f.claim)).toEqual([
    first.claim,
    second.claim,
  ]);
  expect(calls).toHaveBeenCalledTimes(2);
  const previous = saved as { verification: { output: typeof decisions } };
  previous.verification.output.decisions.pop();
  const reverify = new FakeLLM({ 'review.verify': [json(decisions)] });
  const check = vi.spyOn(reverify, 'complete');
  expect((await resume(reverify)).findings).toHaveLength(2);
  expect(check).toHaveBeenCalledTimes(1);
  const control = new FakeLLM({
    'review.verify': [json(boundary), json({ confirmedRequirements: [1], decisions: [keep(1)] })],
    'review.generate': [json({ findings: [first] })],
  });
  const noDiscovery = vi.spyOn(control, 'complete');
  expect((await resume(control, false)).findings).toHaveLength(1);
  expect(noDiscovery).toHaveBeenCalledTimes(3);
});

it('checks numeric operands against exact material evidence without accepting a partial digit or invented value', async () => {
  const questionMaterial = '应发 52 件，已发 12 件，求还需发多少。';
  const numeric = {
    ...input,
    questionMaterial,
    utterances: input.utterances.map((u) => ({
      ...u,
      text: u.speakerRole === 'candidate' ? '还要发40件。' : '请回答题面问题。',
    })),
  };
  async function check(actual: string, left: string) {
    const fake = new FakeLLM({
      'review.verify': [
        json({
          ...boundary,
          requirements: [
            { criterionIndex: 1, source: 'material', quote: '求还需发多少', accepts: '求差' },
          ],
        }),
        json({
          confirmedRequirements: [1],
          decisions: [
            {
              ...keep(1),
              evidenceCheck: { relation: 'supported', materialQuote: actual },
              quantityCheck: { left, operator: '-', right: '12', stated: '40' },
            },
          ],
        }),
      ],
      'review.generate': [
        json({
          findings: [
            {
              ...correct,
              requirementId: 1,
              criterionId: role.criteria[0]!.criterionId,
              claim: '给出正确差额',
              evidence: [{ utteranceId: 'a', quote: '还要发40件' }],
            },
          ],
        }),
      ],
    });
    return (
      await runReview(
        numeric,
        role,
        [],
        { evalRunId: 'unit', recordCall: vi.fn() },
        undefined,
        createModelAdapter(fake, 'fake').generateStructured,
        { checkMaterialEvidence: true, reviewScopeMode: 'match_material' },
      )
    ).verified[0]!;
  }
  expect((await check('应发 52 件，已发 12 件', '52')).verdict).toBe('keep');
  expect((await check('应发 52 件', '52')).validationErrors).toContain('unanchored_quantity_check');
  expect((await check('2 件，已发 12 件', '2')).validationErrors).toContain(
    'unanchored_quantity_check',
  );
  expect((await check('应发 52 件，已发 12 件', '62')).validationErrors).toContain(
    'unanchored_quantity_check',
  );
});

it.each(['你会怎样筛选，又会怎样核对？', '按照什么条件筛选和核对？'])(
  'handles multiple explicit spoken outcomes for %s without inventing material, rejecting an unsupported gap',
  async (spoken) => {
    const oral = {
      ...input,
      questionMaterial: undefined,
      utterances: input.utterances.map((u) => ({
        ...u,
        text: u.speakerRole === 'candidate' ? '我会排除停用或到期的，再与原表逐项核对。' : spoken,
      })),
    };
    const alt = {
      ...correct,
      requirementId: 1,
      criterionId: role.criteria[0]!.criterionId,
      claim: '排除不合格条目与直接筛选合格条目等价。',
      evidence: [{ utteranceId: 'a', quote: '排除停用或到期的' }],
    };
    const speculative = {
      ...first,
      claim: '候选人没有设计图标。',
      evidence: alt.evidence,
      mistakenQuote: alt.evidence[0]!.quote,
    };
    const fake = new FakeLLM({
      'review.verify': [
        json({
          ...boundary,
          requirements: [
            { criterionIndex: 1, source: 'question', quote: '筛选', accepts: '允许等价排除法' },
            { criterionIndex: 2, source: 'question', quote: '核对', accepts: '说明核验' },
          ],
        }),
        json({
          confirmedRequirements: [1, 2],
          decisions: [
            { draftId: 1, verdict: 'keep', reason: '等价解成立' },
            { draftId: 2, verdict: 'insufficient_evidence', reason: '题目没有要求设计图标' },
          ],
        }),
      ],
      'review.generate': [json({ findings: [alt] }), json({ findings: [speculative] })],
    });
    const review = await runReview(
      oral,
      role,
      [],
      { evalRunId: 'unit', recordCall: vi.fn() },
      undefined,
      createModelAdapter(fake, 'fake').generateStructured,
      { checkMaterialEvidence: true, reviewScopeMode: 'match_spoken' },
    );
    expect(review.findings.map((f) => f.claim)).toEqual([alt.claim]);
    expect(review.verified[0]?.finding).toMatchObject({
      questionQuote: '筛选',
      questionUtteranceId: 'q',
    });
    expect(review.verified[0]?.finding).not.toHaveProperty('questionMaterialQuote');
    expect(review.verified[1]?.verdict).toBe('insufficient_evidence');
    expect(review.verified.every((f) => !f.nextAction)).toBe(true);
  },
);

it('allows an isolated material budget experiment without changing either formal review condition', async () => {
  vi.stubEnv('DEEPSEEK_REVIEW_MAX_TOKENS', '24576');
  vi.stubEnv('DEEPSEEK_MATERIAL_MAX_TOKENS', '8192');
  try {
    vi.resetModules();
    const { generationParams } = await import('../../ai/config');
    expect(
      generationParams('review.verify', 'json_object', 'review.material_boundary'),
    ).toMatchObject({ maxTokens: 8192 });
    expect(generationParams('review.verify', 'json_object', 'review.requirements')).toMatchObject({
      maxTokens: 8192,
    });
    expect(generationParams('review.generate', 'json_object')).toMatchObject({ maxTokens: 24576 });
    expect(generationParams('review.direct_baseline', 'json_object')).toEqual(
      generationParams('review.generate', 'json_object'),
    );
    vi.stubEnv('DEEPSEEK_REVIEW_MAX_TOKENS', '4096');
    vi.resetModules();
    const bounded = await import('../../ai/config');
    expect(
      bounded.generationParams('review.verify', 'json_object', 'review.material_boundary'),
    ).toMatchObject({ maxTokens: 4096 });
  } finally {
    vi.unstubAllEnvs();
    vi.resetModules();
  }
});

const correction = {
  draftId: 1,
  suggestion: '只保留同时有效且未过期的条目。',
  singleRemedy: true,
  noExtraAssumptions: true,
  failure: { input: '启用但到期', before: '展示', expected: '不展示', after: '不展示' },
  neighbor: { input: '启用且未到期', before: '展示', expected: '展示', after: '展示' },
  mirror: { input: '停用但未到期', before: '展示', expected: '不展示', after: '不展示' },
};
async function checkAdvice(checks?: unknown[]) {
  const fake = new FakeLLM({
    'review.verify': [
      json(boundary),
      json({ confirmedRequirements: [1], decisions: [keep(1)], repairChecks: checks }),
    ],
    'review.generate': [json({ findings: [{ ...first, suggestion: correction.suggestion }] })],
  });
  return runReview(
    input,
    role,
    [],
    { evalRunId: 'unit', recordCall: vi.fn() },
    undefined,
    createModelAdapter(fake, 'fake').generateStructured,
    { checkMaterialEvidence: true, reviewScopeMode: 'match_material', discovery: false },
  );
}

it('preserves actionable coaching advice in product mode without stripping suggestions into boilerplate', async () => {
  for (const checks of [
    undefined,
    [correction, correction],
    [{ ...correction, draftId: 7 }],
    [{ ...correction, singleRemedy: false }],
    [{ ...correction, noExtraAssumptions: false }],
    [{ ...correction, mirror: null }],
    [{ ...correction, suggestion: '换一条规则' }],
    [{ ...correction, neighbor: { ...correction.neighbor, after: '不展示' } }],
    [{ ...correction, mirror: { ...correction.mirror, after: '展示' } }],
    [{ ...correction, mirror: correction.failure }],
  ]) {
    const result = await checkAdvice(checks);
    expect(result.verified[0]).toMatchObject({
      verdict: 'keep',
      finding: { claim: first.claim, suggestion: correction.suggestion },
      nextAction: { instruction: correction.suggestion },
    });
    expect(result.verified[0]?.nextAction?.instruction).not.toContain('先手推这条反例');
    expect(result.findings[0]?.suggestion).toBe(correction.suggestion);
    expect(result.draft[0]?.proposal.suggestion).toBe(correction.suggestion);
  }
});

it('keeps a single correction that fixes the failure and protects neighboring and symmetric inputs', async () => {
  const result = await checkAdvice([correction]);
  expect(result.verified[0]).toMatchObject({
    decision: { repairStatus: 'checked' },
    nextAction: { instruction: correction.suggestion },
  });
});

it('preserves full diagnosis, demonstration, and public reason in product mode without descriptivePrefix stripping', async () => {
  const actionable = '只保留同时有效且未过期的条目';
  const guidance = '增加到期时间校验';
  const proposal = {
    ...first,
    claim: first.claim + '。建议' + guidance + '。',
    demonstration: {
      premise: '启用但到期。建议' + guidance + '。',
      steps: '按原规则仍会保留。' + actionable + '。',
      result: '误展示过期记录；应改为' + guidance + '。',
    },
    suggestion: correction.suggestion,
  };
  const fake = new FakeLLM({
    'review.generate': [json({ findings: [proposal] })],
    'review.verify': [
      json(boundary),
      json({
        confirmedRequirements: [1],
        decisions: [{ ...keep(1), reason: '请改用' + guidance }],
      }),
    ],
  });
  const result = await runReview(
    input,
    role,
    [],
    { evalRunId: 'unit', recordCall: vi.fn() },
    undefined,
    createModelAdapter(fake, 'fake').generateStructured,
    { checkMaterialEvidence: true, reviewScopeMode: 'match_material', discovery: false },
  );
  const verified = result.verified[0]!;
  expect(verified.finding?.claim).toBe(proposal.claim);
  expect(verified.finding?.suggestion).toBe(correction.suggestion);
  expect(verified.finding?.demonstration).toEqual(proposal.demonstration);
  expect(verified.reason).toBe('请改用' + guidance);
  expect(verified.nextAction?.instruction).toBe(correction.suggestion);
  expect(result.draft[0]!.proposal).toEqual(proposal);
});
