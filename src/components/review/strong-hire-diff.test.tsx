import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StrongHireDiff } from './strong-hire-diff';

describe('StrongHireDiff', () => {
  it('renders bar verdict pill, target level, rejection risk, delivery chips, and side-by-side rewrite', () => {
    const html = renderToStaticMarkup(
      <StrongHireDiff
        barSignal={{
          verdict: 'borderline',
          targetLevel: 'senior',
          rejectionRisk: '未交代业务指标拆解与异常回滚方案',
        }}
        deliveryCheck={{
          starComplete: false,
          ownership: 'mixed',
          structureTip: '先给核心结论，再补充你主导决策的量化收益。',
        }}
        strongRewrite={{
          outline: ['明确目标约束与基线数据', '讲清方案权衡与灰度策略', '量化上线后核心收益'],
          spokenScript:
            '在这个项目中我主导了核心链路重构，首先基于基线数据定位到主要瓶颈，随后通过灰度验证确保无负向影响。',
          deltaNote: '补齐了量化基线、个人主导动作与风险兜底闭环。',
        }}
        originalAnswer="当时我们团队一起做了这个需求，效果还不错。"
      />,
    );

    expect(html).toContain('Borderline · 边缘待补');
    expect(html).toContain('目标职级 · 资深/专家');
    expect(html).toContain('拒录风险 · 未交代业务指标拆解与异常回滚方案');
    expect(html).toContain('STAR 缺环节');
    expect(html).toContain('团队与个人混杂');
    expect(html).toContain('先给核心结论，再补充你主导决策的量化收益。');
    expect(html).toContain('你的原回答');
    expect(html).toContain('当时我们团队一起做了这个需求，效果还不错。');
    expect(html).toContain('高分参考改写');
    expect(html).toContain('明确目标约束与基线数据');
    expect(html).toContain('关键升级点：补齐了量化基线、个人主导动作与风险兜底闭环。');
  });

  it('renders strong hire state with clear ownership and empty original answer fallback', () => {
    const html = renderToStaticMarkup(
      <StrongHireDiff
        barSignal={{
          verdict: 'strong_hire',
          targetLevel: 'mid',
          rejectionRisk: '',
        }}
        deliveryCheck={{
          starComplete: true,
          ownership: 'clear_i',
          structureTip: '保持当前结论先行的表达节奏。',
        }}
        strongRewrite={{
          outline: ['结论先行', '数据验证'],
          spokenScript: '结构清晰，数据闭环完整。',
          deltaNote: '保持现有个人主导叙事与指标闭环。',
        }}
      />,
    );

    expect(html).toContain('Strong Hire · 强通过');
    expect(html).toContain('目标职级 · 初中级');
    expect(html).toContain('STAR 完整');
    expect(html).toContain('个人主导清晰');
    expect(html).not.toContain('拒录风险');
    expect(html).toContain('本题暂无原回答文本。');
  });
});
