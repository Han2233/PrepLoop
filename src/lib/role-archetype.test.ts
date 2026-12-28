import { describe, expect, it } from 'vitest';
import {
  archetypeProfile,
  classifyRoleArchetype,
  roleArchetypeSchema,
  scratchpadModeSchema,
  type RoleArchetype,
} from './role-archetype';

describe('role-archetype schemas', () => {
  it('validates the four archetypes and three scratchpad modes', () => {
    expect(roleArchetypeSchema.options).toEqual([
      'engineering',
      'ai_data',
      'product_ops',
      'design_general',
    ]);
    expect(scratchpadModeSchema.options).toEqual(['code_sql', 'prd_metrics', 'arch_flow']);
    expect(roleArchetypeSchema.safeParse('backend').success).toBe(false);
    expect(scratchpadModeSchema.safeParse('whiteboard').success).toBe(false);
  });
});

describe('classifyRoleArchetype', () => {
  it.each([
    [{ roleId: 'backend' }, 'engineering'],
    [{ roleId: 'frontend' }, 'engineering'],
    [{ roleId: 'mobile' }, 'engineering'],
    [{ roleId: 'sre' }, 'engineering'],
    [{ roleId: 'qa' }, 'engineering'],
    [{ roleId: 'gamedev' }, 'engineering'],
    [{ family: 'software' }, 'engineering'],
    [{ family: 'test' }, 'engineering'],
    [{ family: 'platform' }, 'engineering'],
    [{ roleId: 'ai_app' }, 'ai_data'],
    [{ family: 'ai' }, 'ai_data'],
    [{ family: 'algorithm' }, 'ai_data'],
    [{ family: 'data' }, 'ai_data'],
    [{ family: 'analytics' }, 'ai_data'],
    [{ family: 'product' }, 'product_ops'],
    [{ family: 'operations' }, 'product_ops'],
    [{ family: 'growth' }, 'product_ops'],
    [{ family: 'ads' }, 'product_ops'],
    [{ family: 'payments' }, 'product_ops'],
    [{ family: 'commercial' }, 'product_ops'],
    [{ family: 'ecommerce' }, 'product_ops'],
    [{ family: 'content' }, 'product_ops'],
    [{ family: 'design' }, 'design_general'],
    [{ family: 'pm' }, 'design_general'],
    [{ family: 'other' }, 'design_general'],
    [{ family: 'support' }, 'design_general'],
    [{ family: 'cloudsales' }, 'design_general'],
  ] as const)('classifies exact roleId/family %o as %s', (input, expected) => {
    expect(classifyRoleArchetype(input)).toBe(expected);
  });

  it.each([
    ['高级后端开发工程师', 'engineering'],
    ['Senior Frontend Developer (React)', 'engineering'],
    ['iOS 客户端开发', 'engineering'],
    ['SRE / DevOps 运维工程师', 'engineering'],
    ['QA Automation / 测开工程师', 'engineering'],
    ['游戏服务端开发', 'engineering'],
    ['广告后端工程师', 'engineering'],
    ['Payments Engineer', 'engineering'],
    ['AI 应用开发工程师', 'ai_data'],
    ['LLM / Agent Engineer', 'ai_data'],
    ['推荐算法工程师', 'ai_data'],
    ['数据开发工程师', 'ai_data'],
    ['Data Analyst / 商业分析', 'ai_data'],
    ['高级产品经理', 'product_ops'],
    ['AI 产品经理', 'product_ops'],
    ['数据产品经理', 'product_ops'],
    ['用户增长运营', 'product_ops'],
    ['商业化广告投放专家', 'product_ops'],
    ['支付产品专家', 'product_ops'],
    ['交互设计师', 'design_general'],
    ['Senior Product Designer', 'design_general'],
    ['项目经理 / PMO', 'design_general'],
    ['Technical Project Manager (PM)', 'design_general'],
  ] as const)('classifies title "%s" as %s', (title, expected) => {
    expect(classifyRoleArchetype({ title })).toBe(expected);
  });

  it('prefers roleId and family over title, and title over goal', () => {
    expect(
      classifyRoleArchetype({
        roleId: 'backend',
        family: 'product',
        title: '交互设计师',
        goal: '准备商业化增长分析',
      }),
    ).toBe('engineering');
    expect(
      classifyRoleArchetype({
        roleId: 'custom_unknown_role',
        family: 'analytics',
        title: '前端工程师',
      }),
    ).toBe('ai_data');
    expect(
      classifyRoleArchetype({
        title: '前端工程师',
        goal: '准备商业化产品和 ROI 指标拆解',
      }),
    ).toBe('engineering');
  });

  it('falls back to goal signals when roleId, family, and title are absent or unknown', () => {
    expect(classifyRoleArchetype({ goal: '准备 RAG 检索与模型评估面试' })).toBe('ai_data');
    expect(classifyRoleArchetype({ goal: '冲刺高并发缓存和 MySQL 事务面试' })).toBe('engineering');
    expect(classifyRoleArchetype({ goal: '梳理 DAU 留存漏斗与商业化 ROI 方案' })).toBe(
      'product_ops',
    );
    expect(classifyRoleArchetype({ goal: '准备设计系统与可用性测试作品集复盘' })).toBe(
      'design_general',
    );
  });

  it('avoids ASCII substring false positives and defaults empty or unknown roles to design_general', () => {
    expect(classifyRoleArchetype()).toBe('design_general');
    expect(classifyRoleArchetype({})).toBe('design_general');
    expect(classifyRoleArchetype({ title: '   ', goal: '   ' })).toBe('design_general');
    // "ai" must not match inside "Detail" or "Retail"; "pm" must not match inside "npm".
    expect(classifyRoleArchetype({ title: 'Retail Store Coordinator' })).toBe('design_general');
    expect(classifyRoleArchetype({ title: 'Detail-oriented Office Manager' })).toBe(
      'design_general',
    );
    expect(classifyRoleArchetype({ roleId: 'unknown_role', family: 'unknown_family' })).toBe(
      'design_general',
    );
  });
});

describe('archetypeProfile', () => {
  it('returns valid labels, scratchpad defaults, and grilling pressure hints for all 4 archetypes', () => {
    const expectedDefaults: Record<RoleArchetype, string> = {
      engineering: 'code_sql',
      ai_data: 'code_sql',
      product_ops: 'prd_metrics',
      design_general: 'arch_flow',
    };
    for (const archetype of roleArchetypeSchema.options) {
      const profile = archetypeProfile(archetype);
      expect(profile.archetype).toBe(archetype);
      expect(profile.label.length).toBeGreaterThan(0);
      expect(profile.description.length).toBeGreaterThan(0);
      expect(profile.defaultScratchpadMode).toBe(expectedDefaults[archetype]);
      expect(profile.allowedScratchpadModes).toContain(profile.defaultScratchpadMode);
      expect(profile.pressureFocusHints.length).toBeGreaterThanOrEqual(3);
      for (const mode of profile.allowedScratchpadModes) {
        expect(scratchpadModeSchema.safeParse(mode).success).toBe(true);
      }
    }
  });
});
