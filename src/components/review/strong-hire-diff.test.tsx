import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StrongHireDiff } from './strong-hire-diff';

describe('StrongHireDiff', () => {
  it('renders bar verdict pill, target level, rejection risk, delivery chips, and side-by-side rewrite', () => {
    const html = renderToStaticMarkup(
      <StrongHireDiff
        barSignal={{
          verdict: 'lean_no',
          targetLevel: '高级岗位 / L6',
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

    expect(html).toContain('Lean No · 暂未达线');
    expect(html).toContain('目标职级 · 高级岗位 / L6');
    expect(html).toContain('拒录风险 · 未交代业务指标拆解与异常回滚方案');
    expect(html).toContain('STAR 缺环节');
    expect(html).toContain('主导度一般');
    expect(html).toContain('先给核心结论，再补充你主导决策的量化收益。');
    expect(html).toContain('你的原回答');
    expect(html).toContain('当时我们团队一起做了这个需求，效果还不错。');
    expect(html).toContain('高分参考改写');
    expect(html).toContain('明确目标约束与基线数据');
    expect(html).toContain('关键升级点：补齐了量化基线、个人主导动作与风险兜底闭环。');
  });

  it('omits rejection risk callout when no risk is flagged and renders strong hire state', () => {
    const html = renderToStaticMarkup(
      <StrongHireDiff
        barSignal={{ verdict: 'strong_hire', targetLevel: '资深专家' }}
        deliveryCheck={{ starComplete: true, ownership: 'strong' }}
        strongRewrite={{
          outline: ['结论先行'],
          spokenScript: '结构清晰，数据闭环完整。',
        }}
      />,
    );

    expect(html).toContain('Strong Hire · 远超录用线');
    expect(html).toContain('STAR 完整');
    expect(html).toContain('主导度强');
    expect(html).not.toContain('拒录风险');
    expect(html).toContain('本题暂无原回答文本。');
  });
});
