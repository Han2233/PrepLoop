import { describe, expect, it, vi } from 'vitest';
import { FakeLLM } from '../../ai/fake';
import { createModelAdapter } from '../../ai/model';
import { retrievalDefaults } from '../../retrieval/retrieval-snapshot';
import type { prepareLesson } from './index';
import { runV2LessonPipeline } from './v2-pipeline';

const ctx = { evalRunId: 'v2-pipeline-test', recordCall: vi.fn() };

function makePrepared(
  overrides: {
    roleId?: string;
    roleName?: string;
    skillId?: string;
    skill?: string;
  } = {},
): NonNullable<ReturnType<typeof prepareLesson>> {
  const roleId = overrides.roleId ?? 'backend';
  const skillId = overrides.skillId ?? 'backend.concurrency.locks';
  return {
    skillId,
    retrieval: {
      ...retrievalDefaults,
      roleId,
      query: overrides.skill ?? '并发一致性控制',
      skillIds: [skillId],
      hits: [
        {
          passageId: 'card.sample#p1',
          cardId: 'card.sample',
          cardVersion: '1',
          title: '核心参考卡片',
          text: '关键边界与回滚条件说明。',
          sourceTitle: '官方文档',
          sourceUrl: 'https://example.test/doc',
          sourceVersion: '2026',
          score: 1,
        },
      ],
    },
    materials: {
      role: overrides.roleName ?? '后端开发工程师',
      skill: overrides.skill ?? '并发一致性控制',
      exercise: '说明在高并发下如何避免脏写并给出降级边界。',
      criteria: ['讲清执行顺序与状态变化', '给出异常兜底方案'],
      requirements: [],
      passages: [{ number: 1, title: '核心参考卡片', text: '关键边界与回滚条件说明。' }],
      feedback: null,
    },
  };
}

describe('runV2LessonPipeline', () => {
  it('runs 2-call compose + sanity in interactive mode and maps cited passages', async () => {
    const llm = new FakeLLM();
    const complete = vi.spyOn(llm, 'complete');
    const adapter = createModelAdapter(llm, 'fake');
    const checkpoints: string[] = [];

    const result = await runV2LessonPipeline(makePrepared(), ctx, {
      format: 'interactive',
      generate: adapter.generateStructured,
      checkpoint: async (step) => {
        checkpoints.push(step);
      },
    });

    expect(complete).toHaveBeenCalledTimes(2);
    expect(complete.mock.calls[0]![0].purpose).toBe('lesson.compose');
    expect(complete.mock.calls[1]![0].purpose).toBe('lesson.sanity');
    expect(checkpoints).toEqual(['generating', 'auditing', 'publishing']);
    expect(result.roleArchetype).toBe('engineering');
    expect(result.format).toBe('interactive');
    expect(result.sanityOutcome).toBe('pass');
    expect(result.content.v2).toMatchObject({
      version: 2,
      format: 'interactive',
    });
    expect(result.content.steps[0]?.diagram?.kind).toBe('interleaving');
    expect(result.content.sourcePassageIds).toEqual(['card.sample#p1']);
    expect(result.content.steps[0]?.sourcePassageIds).toEqual(['card.sample#p1']);
    expect(result.content.target).toEqual({
      exercise: '说明在高并发下如何避免脏写并给出降级边界。',
      criteria: ['讲清执行顺序与状态变化', '给出异常兜底方案'],
    });
  });

  it('applies inline patches returned by sanityCheckV2Lesson without rewriting', async () => {
    const llm = new FakeLLM({
      'lesson.sanity': [
        {
          content: JSON.stringify({
            verdict: 'patched',
            patches: {
              pitch60s: '已由质检修正的 60 秒口述模板。',
              stepBodies: [{ stepIndex: 0, body: '修正后的第一步讲解正文。' }],
            },
          }),
        },
      ],
    });
    const complete = vi.spyOn(llm, 'complete');
    const adapter = createModelAdapter(llm, 'fake');

    const result = await runV2LessonPipeline(
      makePrepared({ roleId: 'ai_app', roleName: 'AI 应用工程师', skill: '检索召回质量排障' }),
      ctx,
      { format: 'interactive', generate: adapter.generateStructured },
    );

    expect(complete).toHaveBeenCalledTimes(2);
    expect(result.roleArchetype).toBe('ai_data');
    expect(result.sanityOutcome).toBe('patched');
    expect(result.content.v2.pitch60s).toBe('已由质检修正的 60 秒口述模板。');
    expect(result.content.steps[0]?.body).toBe('修正后的第一步讲解正文。');
    expect(result.content.steps[0]?.diagram?.kind).toBe('pipeline_probe');
  });

  it('gracefully publishes Call 1 directly when Call 2 throws or times out', async () => {
    const failingSanity = new FakeLLM({
      'lesson.sanity': [{ fail: true, errorType: 'connection.timeout' }],
    });
    const failedResult = await runV2LessonPipeline(makePrepared(), ctx, {
      format: 'interactive',
      generate: createModelAdapter(failingSanity, 'fake').generateStructured,
    });
    expect(failedResult.sanityOutcome).toBe('fallback');
    expect(failedResult.sanityCall).toBeUndefined();
    expect(failedResult.content.v2.version).toBe(2);
    expect(failedResult.content.steps.length).toBeGreaterThanOrEqual(2);

    const baseAdapter = createModelAdapter(new FakeLLM(), 'fake').generateStructured;
    const slowSanityResult = await runV2LessonPipeline(makePrepared(), ctx, {
      format: 'interactive',
      sanityTimeoutMs: 20,
      generate: async (request) => {
        if (request.purpose === 'lesson.sanity') {
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(resolve, 200);
            request.signal?.addEventListener(
              'abort',
              () => {
                clearTimeout(timer);
                reject(request.signal?.reason ?? new Error('aborted'));
              },
              { once: true },
            );
          });
        }
        return baseAdapter(request);
      },
    });
    expect(slowSanityResult.sanityOutcome).toBe('fallback');
    expect(slowSanityResult.content.v2.version).toBe(2);
  });

  it('runs a single fast compose call in drill_card mode and skips sanity check', async () => {
    const llm = new FakeLLM();
    const complete = vi.spyOn(llm, 'complete');
    const adapter = createModelAdapter(llm, 'fake');

    const result = await runV2LessonPipeline(
      makePrepared({ roleId: 'product', roleName: '增长产品经理', skill: '补贴与 ROI 权衡' }),
      ctx,
      { format: 'drill_card', generate: adapter.generateStructured },
    );

    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete.mock.calls[0]![0].purpose).toBe('lesson.compose');
    expect(result.roleArchetype).toBe('product_ops');
    expect(result.format).toBe('drill_card');
    expect(result.sanityOutcome).toBe('skipped');
    expect(result.content.v2.format).toBe('drill_card');
    expect(result.content.steps).toHaveLength(1);
    expect(result.content.steps[0]?.diagram).toBeUndefined();
  });
});
