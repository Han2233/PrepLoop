import { describe, expect, it, vi } from 'vitest';
import { FakeLLM } from '../../ai/fake';
import { createModelAdapter } from '../../ai/model';
import { loadKnowledgeCards } from '../../content/load-knowledge-cards';
import { loadRoleConfig } from '../../content/load-role-config';
import { locateQuoteSpan, runProductReview } from './product-review';

describe('locateQuoteSpan', () => {
  it('locates exact quotes and maps punctuation-drifted quotes back to exact verbatim slices', () => {
    const text = '我们用了 SETNX，紧接着调用 EXPIRE 设 30 秒，这样绝对安全！';
    expect(locateQuoteSpan(text, 'SETNX，紧接着调用 EXPIRE')).toEqual({
      charStart: 5,
      charEnd: 23,
      quote: 'SETNX，紧接着调用 EXPIRE',
    });
    const drifted = locateQuoteSpan(text, 'SETNX, 紧接着调用EXPIRE 设30秒');
    expect(drifted).not.toBeNull();
    expect(text.slice(drifted!.charStart, drifted!.charEnd)).toBe(drifted!.quote);
    expect(drifted!.quote).toBe('SETNX，紧接着调用 EXPIRE 设 30 秒');
    expect(locateQuoteSpan(text, '完全不存在的一段原话')).toBeNull();
  });
});

describe('runProductReview', () => {
  it('runs a single uncapped thinking pass, resolves out-of-rubric criteria, and grounds audio spans', async () => {
    const role = await loadRoleConfig('backend');
    const cards = await loadKnowledgeCards(role);
    const cacheSkill = role.skills
      .flatMap((a) => a.topics)
      .find((t) => t.skillId.includes('cache'))!;
    const answerText = '用 Redis 分布式锁只要先 SETNX 再 EXPIRE 就绝对安全，结束直接 DEL 就行。';
    const fake = new FakeLLM({
      'review.product': [
        {
          content: JSON.stringify({
            findings: [
              {
                criterionId: null,
                issueType: 'knowledge_gap',
                claim:
                  'SETNX 与 EXPIRE 非原子，两条命令之间崩溃会造成永不过期死锁；直接 DEL 会在锁超时后误删他人锁。',
                evidence: [
                  { utteranceId: 'ua', quote: '先 SETNX 再 EXPIRE 就绝对安全，结束直接 DEL 就行' },
                ],
                mistakenQuote: '先 SETNX 再 EXPIRE 就绝对安全',
                materialQuote: null,
                passageIds: ['nonexistent-passage-id'],
                suggestion:
                  '改用 SET key uniqueVal NX PX 30000 原子加锁，释放时用 Lua 比较 value 再删除。',
              },
            ],
            barSignal: {
              verdict: 'no_hire',
              targetLevel: 'mid',
              rejectionRisk: '核心分布式锁机制答反，遗漏非原子加锁死锁与误删他人锁风险。',
            },
            deliveryCheck: {
              starComplete: false,
              ownership: 'clear_i',
              structureTip: '按加锁原子性、锁续期与安全释放三段说明。',
            },
            strongRewrite: {
              outline: [
                '指出 SETNX+EXPIRE 非原子死锁风险',
                '用 SET NX PX 原子加锁',
                '用唯一 value + Lua 释放',
              ],
              spokenScript:
                '不能先 SETNX 再 EXPIRE，要用 SET key value NX PX 30000 原子加锁，释放用 Lua 校验 value 后再 DEL。',
              deltaNote: '纠正了非原子加锁与直接 DEL 两大硬伤。',
            },
          }),
        },
      ],
    });
    const spy = vi.spyOn(fake, 'complete');
    const result = await runProductReview(
      {
        revisionId: 'rev-1',
        qaItemId: 'qa-redis-lock',
        roleId: role.roleId,
        roleConfigVersion: role.version,
        rubricVersion: role.rubricVersion,
        resume: null,
        jobDescription: null,
        skillIds: [cacheSkill.skillId],
        followUpIndex: 0,
        questionUtteranceIds: ['uq'],
        answerUtteranceIds: ['ua'],
        utterances: [
          {
            utteranceId: 'uq',
            revisionId: 'rev-1',
            speakerRole: 'interviewer',
            text: '用 Redis 实现分布式锁为什么不能先 SETNX 再 EXPIRE？',
            timingPrecision: 'none',
          },
          {
            utteranceId: 'ua',
            revisionId: 'rev-1',
            speakerRole: 'candidate',
            text: answerText,
            timingPrecision: 'segment',
            mediaAssetId: 'media-1',
            startMs: 1000,
            endMs: 9000,
          },
        ],
      },
      role,
      cards,
      { evalRunId: 'unit', recordCall: vi.fn() },
      undefined,
      createModelAdapter(fake, 'fake').generateStructured,
    );

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]![0].purpose).toBe('review.product');
    expect(spy.mock.calls[0]![0].params).toEqual({
      thinking: 'enabled',
      reasoningEffort: 'low',
      responseFormat: 'json_object',
    });
    expect(result.status).toBe('reviewed');
    if (result.status !== 'reviewed') throw new Error('Expected reviewed');
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]?.issueType).toBe('knowledge_gap');
    expect(result.verified[0]?.finding?.evidence[0]).toMatchObject({
      utteranceId: 'ua',
      audio: { mediaAssetId: 'media-1', precision: 'segment', startMs: 1000, endMs: 9000 },
    });
    // Hallucinated passageIds are stripped programmatically.
    expect(result.verified[0]?.finding?.references).toEqual([]);
    expect(result.verified[0]?.nextAction).toEqual({
      type: 'learn',
      instruction: expect.stringContaining('Lua'),
    });
    expect(result.coachInsight).toMatchObject({
      qaItemId: 'qa-redis-lock',
      barSignal: { verdict: 'no_hire' },
    });
    expect(result.calls[0]).toMatchObject({
      purpose: 'review.product',
      coachInsight: { qaItemId: 'qa-redis-lock' },
    });
  });

  it('never fabricates quotes when a model cites text absent from the answer', async () => {
    const role = await loadRoleConfig('backend');
    const cards = await loadKnowledgeCards(role);
    const skillId = role.skills[0]!.topics[0]!.skillId;
    const fake = new FakeLLM({
      'review.product': [
        {
          content: JSON.stringify({
            findings: [
              {
                criterionId: null,
                issueType: 'knowledge_gap',
                claim: '虚构引文测试。',
                evidence: [{ utteranceId: 'ua', quote: '这段话候选人根本没说过' }],
                mistakenQuote: null,
                materialQuote: null,
                passageIds: [],
                suggestion: '补齐说明。',
              },
            ],
            barSignal: { verdict: 'borderline', targetLevel: 'mid', rejectionRisk: '风险提示。' },
            deliveryCheck: { starComplete: false, ownership: 'mixed', structureTip: '建议。' },
            strongRewrite: {
              outline: ['要点一', '要点二'],
              spokenScript: '示范回答。',
              deltaNote: '提升点。',
            },
          }),
        },
      ],
    });
    const result = await runProductReview(
      {
        revisionId: 'rev-2',
        qaItemId: 'qa-ungrounded',
        roleId: role.roleId,
        roleConfigVersion: role.version,
        rubricVersion: role.rubricVersion,
        resume: null,
        jobDescription: null,
        skillIds: [skillId],
        followUpIndex: 0,
        questionUtteranceIds: ['uq'],
        answerUtteranceIds: ['ua'],
        utterances: [
          {
            utteranceId: 'uq',
            revisionId: 'rev-2',
            speakerRole: 'interviewer',
            text: '介绍一下索引设计？',
            timingPrecision: 'none',
          },
          {
            utteranceId: 'ua',
            revisionId: 'rev-2',
            speakerRole: 'candidate',
            text: '我会按最左前缀建联合索引。',
            timingPrecision: 'none',
          },
        ],
      },
      role,
      cards,
      { evalRunId: 'unit', recordCall: vi.fn() },
      undefined,
      createModelAdapter(fake, 'fake').generateStructured,
    );
    expect(result.status).toBe('reviewed');
    if (result.status !== 'reviewed') throw new Error('Expected reviewed');
    expect(result.findings).toEqual([]);
    expect(result.verified[0]?.verdict).toBe('insufficient_evidence');
  });
});
