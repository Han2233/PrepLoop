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
            dimensionScores: {
              depth: 42,
              depthNote: '核心分布式锁原子性与安全释放机制均答错。',
              evidence: 55,
              evidenceNote: '仅陈述错误做法，无实证或边界说明。',
              resilience: 38,
              resilienceNote: '未考虑崩溃死锁与误删他人锁的兜底。',
              clarity: 65,
              clarityNote: '表达简短但结论错误。',
            },
            progressAttribution: null,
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
      rubricScore: {
        total: 49,
        archetype: 'engineering',
      },
    });
    expect(result.coachInsight.rubricScore?.dimensions).toHaveLength(4);
    expect(result.calls[0]).toMatchObject({
      purpose: 'review.product',
      coachInsight: { qaItemId: 'qa-redis-lock', rubricScore: { total: 49 } },
    });
  });

  it('scores retakes blindly without sending prior numeric scores and computes deterministic delta', async () => {
    const role = await loadRoleConfig('backend');
    const cards = await loadKnowledgeCards(role);
    const cacheSkill = role.skills
      .flatMap((a) => a.topics)
      .find((t) => t.skillId.includes('cache'))!;
    const answerText =
      '我改用 SET key uniqueToken NX PX 30000 原子加锁，释放时通过 Lua 脚本比对 token 再 DEL，同时引入看门狗续期防止业务超时锁提前过期。';
    const fake = new FakeLLM({
      'review.product': [
        {
          content: JSON.stringify({
            findings: [
              {
                criterionId: null,
                issueType: null,
                claim: '完整讲清了原子加锁、唯一 token 防误删与看门狗续期闭环。',
                evidence: [
                  { utteranceId: 'ua', quote: 'SET key uniqueToken NX PX 30000 原子加锁' },
                ],
                mistakenQuote: null,
                materialQuote: null,
                passageIds: [],
                suggestion: null,
              },
            ],
            barSignal: {
              verdict: 'hire',
              targetLevel: 'mid',
              rejectionRisk: '当前回答达到预期门槛，无明显挂点。',
            },
            deliveryCheck: {
              starComplete: true,
              ownership: 'clear_i',
              structureTip: '结构清晰，可补充主从切换丢锁权衡。',
            },
            strongRewrite: {
              outline: ['SET NX PX 原子加锁', '唯一 token + Lua 原子释放', '看门狗续期与容错'],
              spokenScript: answerText,
              deltaNote: '完整补齐了上次缺失的原子加锁与安全释放机制。',
            },
            dimensionScores: {
              depth: 85,
              depthNote: '原子加锁、安全释放与续期机制准确。',
              evidence: 80,
              evidenceNote: '给出了明确命令与边界场景。',
              resilience: 82,
              resilienceNote: '覆盖了误删与超时续期兜底。',
              clarity: 84,
              clarityNote: '逻辑流畅、重点明确。',
            },
            progressAttribution: '补齐了 SET NX PX 原子加锁与 Lua 校验释放两大核心缺口。',
          }),
        },
      ],
    });
    const spy = vi.spyOn(fake, 'complete');
    const result = await runProductReview(
      {
        revisionId: 'rev-retake-1',
        qaItemId: 'qa-redis-lock-retake',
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
            revisionId: 'rev-retake-1',
            speakerRole: 'interviewer',
            text: '用 Redis 实现分布式锁为什么不能先 SETNX 再 EXPIRE？',
            timingPrecision: 'none',
          },
          {
            utteranceId: 'ua',
            revisionId: 'rev-retake-1',
            speakerRole: 'candidate',
            text: answerText,
            timingPrecision: 'none',
          },
        ],
      },
      role,
      cards,
      { evalRunId: 'unit-retake', recordCall: vi.fn() },
      undefined,
      createModelAdapter(fake, 'fake').generateStructured,
      {
        priorAttempt: {
          priorAnswerExcerpt: '先 SETNX 再 EXPIRE，结束直接 DEL。',
          priorGaps: ['SETNX 与 EXPIRE 非原子死锁', '直接 DEL 误删他人锁'],
          gapCount: 2,
          score: {
            total: 49,
            archetype: 'engineering',
            dimensions: [
              { key: 'depth', label: '机制深度与准确度', weight: 0.35, score: 42, note: '旧答错' },
              { key: 'evidence', label: '个人归因与证据', weight: 0.25, score: 55, note: '无边界' },
              {
                key: 'resilience',
                label: '边界兜底与权衡',
                weight: 0.2,
                score: 38,
                note: '缺兜底',
              },
              { key: 'clarity', label: '表达结构与清晰度', weight: 0.2, score: 65, note: '偏简略' },
            ],
          },
        },
      },
    );

    const promptPayload = spy.mock.calls[0]![0].messages[0]!.content;
    // Prior numeric score must NEVER be sent to the model (blind scoring against anchoring bias).
    expect(promptPayload).not.toContain('"total":49');
    expect(promptPayload).toContain('SETNX 与 EXPIRE 非原子死锁');

    expect(result.status).toBe('reviewed');
    if (result.status !== 'reviewed') throw new Error('Expected reviewed');
    expect(result.coachInsight.barSignal.verdict).toBe('hire');
    expect(result.coachInsight.rubricScore?.total).toBe(83);
    expect(result.coachInsight.rubricScore?.delta).toMatchObject({
      previousTotal: 49,
      currentTotal: 83,
      delta: 34,
      direction: 'improved',
      attribution: expect.stringContaining('SET NX PX'),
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
            dimensionScores: {
              depth: 65,
              depthNote: '基础方向正确。',
              evidence: 62,
              evidenceNote: '缺少具体表结构例证。',
              resilience: 60,
              resilienceNote: '未提回表与边界条件。',
              clarity: 68,
              clarityNote: '表达较简洁。',
            },
            progressAttribution: null,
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
