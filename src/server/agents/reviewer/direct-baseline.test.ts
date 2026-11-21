import { expect, it, vi } from 'vitest';
import { FakeLLM } from '../../ai/fake';
import { createModelAdapter } from '../../ai/model';
import { loadKnowledgeCards } from '../../content/load-knowledge-cards';
import { loadRoleConfig } from '../../content/load-role-config';
import type { ReviewInput } from '../../domain/review-input';
import { runReview } from '../../pipelines/review';
import { directBaselinePromptRef, runDirectBaseline } from './direct-baseline';

const role = await loadRoleConfig('backend');
const targetSkill = role.criteria[0]!.skillId;
const revisionId = 'private-revision';
const source: ReviewInput = {
  roleId: role.roleId,
  roleConfigVersion: role.version,
  rubricVersion: role.rubricVersion,
  qaItemId: 'private-qa-id',
  revisionId,
  skillIds: [targetSkill],
  followUpIndex: 1,
  resume: { id: 'private-resume-id', text: '合成的仓库维护经历' },
  jobDescription: null,
  questionUtteranceIds: ['q'],
  answerUtteranceIds: ['a'],
  utterances: [
    { revisionId, utteranceId: 'previous', speakerRole: 'candidate', text: '我负责盘点。' },
    { revisionId, utteranceId: 'q', speakerRole: 'interviewer', text: '你是怎样复查差异的？' },
    {
      revisionId,
      utteranceId: 'a',
      speakerRole: 'candidate',
      text: '我忘记了，能先确认你说的是哪一次盘点吗？',
    },
  ],
};
const clarification = {
  issueType: 'insufficient_context',
  claim: '回答请求确认盘点范围。',
  suggestion: '请先确认面试官指的是哪次盘点。',
};

it('makes one direct call using precisely the shared dialogue, model and parameters', async () => {
  const llm = new FakeLLM({
    'review.direct_baseline': [{ content: JSON.stringify({ findings: [clarification] }) }],
  });
  const complete = vi.spyOn(llm, 'complete');
  const generate = createModelAdapter(llm, 'one-model').generateStructured;
  const ctx = { evalRunId: 'synthetic', recordCall: vi.fn() };
  const direct = await runDirectBaseline(source, role, ctx, undefined, generate);
  expect(direct).toMatchObject({
    status: 'reviewed',
    findings: [clarification],
    calls: [
      {
        purpose: 'review.direct_baseline',
        requestedModel: 'one-model',
        systemFingerprint: 'fake-v1',
        promptRef: directBaselinePromptRef,
      },
    ],
  });
  expect(complete).toHaveBeenCalledTimes(1);
  expect(ctx.recordCall).toHaveBeenCalledTimes(1);
  const pipeline = await runReview(
    source,
    role,
    await loadKnowledgeCards(role),
    ctx,
    undefined,
    generate,
  );
  const [baseline, draft, verify] = complete.mock.calls.map(([request]) => request);
  const { criteria, passages, ...shared } = JSON.parse(draft!.messages[0]!.content);
  expect(criteria.length).toBeGreaterThan(0);
  expect(Array.isArray(passages)).toBe(true);
  expect(JSON.parse(baseline!.messages[0]!.content)).toEqual(shared);
  expect(Object.keys(shared).sort()).toEqual([
    'answerUtteranceIds',
    'dialogue',
    'documents',
    'followUpIndex',
    'questionUtteranceIds',
    'roleName',
  ]);
  expect(baseline!.messages[0]!.content).not.toContain('private-');
  expect(baseline!.params).toEqual(draft!.params);
  expect(baseline!.params).toEqual(verify!.params);
  expect(direct.source).toEqual(pipeline.source);
});

it('skips an unconfirmed or absent target answer even when a prior candidate turn exists', async () => {
  const ctx = { evalRunId: 'skip', recordCall: vi.fn() };
  for (const input of [
    { ...source, answerUtteranceIds: [] },
    {
      ...source,
      utterances: source.utterances.map((u) =>
        u.utteranceId === 'a' ? { ...u, speakerRole: 'unknown' as const } : u,
      ),
    },
  ]) {
    expect(await runDirectBaseline(input, role, ctx)).toMatchObject({
      status: 'no_candidate_answer',
      findings: [],
      calls: [],
    });
  }
  await expect(
    runDirectBaseline({ ...source, answerUtteranceIds: ['absent'] }, role, ctx),
  ).rejects.toThrow('boundaries');
  expect(ctx.recordCall).not.toHaveBeenCalled();
});

it('rejects malformed outputs and records failed attempts without returning empty feedback', async () => {
  const bad = { content: JSON.stringify({ findings: [{ ...clarification, suggestion: null }] }) };
  const generate = createModelAdapter(
    new FakeLLM({ 'review.direct_baseline': [bad, bad] }),
    'fake',
  ).generateStructured;
  const ctx = { evalRunId: 'invalid', recordCall: vi.fn() };
  await expect(runDirectBaseline(source, role, ctx, undefined, generate)).rejects.toMatchObject({
    code: 'invalid_schema',
  });
  expect(ctx.recordCall).toHaveBeenCalledTimes(2);
  expect(ctx.recordCall.mock.calls.every(([call]) => call.status === 'failed')).toBe(true);
});
