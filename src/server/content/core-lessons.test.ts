import { describe, expect, it } from 'vitest';
import { lessonSchema } from '../../lib/lesson';
import { loadCoreLessons, matchCoreLesson } from './core-lessons';

describe('core lessons pack', () => {
  it('loads and validates all 8 curated v2 interactive lessons against lessonSchema', async () => {
    const entries = await loadCoreLessons();
    expect(entries).toHaveLength(8);

    const simulatorKinds = new Set<string>();
    const archetypes = new Set<string>();

    for (const entry of entries) {
      const parsed = lessonSchema.parse(entry.lesson);
      expect(parsed.v2).toBeDefined();
      expect(parsed.v2?.version).toBe(2);
      expect(parsed.v2?.format).toBe('interactive');
      expect(parsed.v2?.pitch60s.length).toBeGreaterThanOrEqual(80);
      expect(parsed.v2?.interviewTraps.length).toBeGreaterThanOrEqual(2);
      expect(parsed.v2?.interviewTraps.length).toBeLessThanOrEqual(3);
      expect(parsed.v2?.speakBackDrill.keySignals.length).toBeGreaterThanOrEqual(3);

      const firstDiagram = parsed.steps[0]?.diagram;
      expect(firstDiagram).toBeDefined();
      expect(firstDiagram?.kind).toBe(entry.simulatorKind);
      if (firstDiagram?.kind === 'sequence') {
        expect(firstDiagram.branches?.length).toBeGreaterThanOrEqual(2);
      }
      simulatorKinds.add(entry.simulatorKind);
      archetypes.add(entry.roleArchetype);
    }

    expect(simulatorKinds).toEqual(
      new Set(['pipeline_probe', 'budget_sim', 'interleaving', 'sequence']),
    );
    expect(archetypes).toEqual(new Set(['ai_data', 'engineering', 'product_ops']));
  });

  it('deterministically matches by exact skillId, exact title, and topic keywords', async () => {
    const bySkill = await matchCoreLesson({
      topic: '任意标题',
      skillId: 'core.be.cache-interleaving',
    });
    expect(bySkill?.slug).toBe('be-cache-interleaving');

    const byTitle = await matchCoreLesson({
      topic: 'MySQL InnoDB 间隙锁与事务隔离',
    });
    expect(byTitle?.slug).toBe('be-mysql-lock-interleaving');

    const rag = await matchCoreLesson({
      topic: '线上 RAG 混合召回与 Rerank 排障',
      roleArchetype: 'ai_data',
    });
    expect(rag?.slug).toBe('ai-rag-pipeline-probe');

    const kv = await matchCoreLesson({
      topic: '大模型推理 TTFT 优化与 KV-Cache 降本',
      roleArchetype: 'ai_data',
    });
    expect(kv?.slug).toBe('ai-inference-kv-budget');

    const idem = await matchCoreLesson({
      topic: '支付写接口幂等防重与下游超时补偿',
      roleArchetype: 'engineering',
    });
    expect(idem?.slug).toBe('be-idempotent-branch-flow');

    const funnel = await matchCoreLesson({
      topic: '核心转化漏斗突然下跌如何归因',
      roleArchetype: 'product_ops',
    });
    expect(funnel?.slug).toBe('pm-funnel-pipeline-probe');

    const subsidy = await matchCoreLesson({
      topic: '拉新补贴与优惠券 ROI 留存平衡',
      roleArchetype: 'design_general',
    });
    expect(subsidy?.slug).toBe('ops-subsidy-roi-budget');
  });

  it('respects roleArchetype isolation and returns null for unrelated topics', async () => {
    const crossRole = await matchCoreLesson({
      topic: '核心转化漏斗归因',
      roleArchetype: 'engineering',
    });
    expect(crossRole).toBeNull();

    const unrelated = await matchCoreLesson({
      topic: '联合索引与执行计划',
      roleArchetype: 'engineering',
    });
    expect(unrelated).toBeNull();
  });
});
