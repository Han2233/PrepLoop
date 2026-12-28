import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  defaultScratchpadMode,
  formatScratchpadAttachment,
  ScratchpadPanel,
} from './scratchpad-panel';

describe('ScratchpadPanel', () => {
  it('picks the default scratchpad mode from the role archetype profile', () => {
    expect(defaultScratchpadMode('engineering')).toBe('code_sql');
    expect(defaultScratchpadMode('ai_data')).toBe('code_sql');
    expect(defaultScratchpadMode('product_ops')).toBe('prd_metrics');
    expect(defaultScratchpadMode('design_general')).toBe('arch_flow');
  });

  it('renders all three universal modes, line numbers, and the submit-with-answer toggle', () => {
    const html = renderToStaticMarkup(
      <ScratchpadPanel
        mode="prd_metrics"
        onModeChange={() => {}}
        value={'北极星指标：次日留存\n拆分维度：渠道与新老客'}
        onChange={() => {}}
        includeWithAnswer
        onIncludeChange={() => {}}
      />,
    );

    expect(html).toContain('代码 / SQL');
    expect(html).toContain('指标树 / PRD');
    expect(html).toContain('流程 / 架构');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('随本次回答一起提交给面试官');
    expect(html).toContain('checked=""');
    expect(html).toContain('北极星指标：次日留存');
    expect(html).toContain('>1<');
    expect(html).toContain('>2<');
  });

  it('formats line-numbered scratchpad content cleanly and skips empty content', () => {
    expect(formatScratchpadAttachment('code_sql', '   \n  ')).toBe('');

    const formatted = formatScratchpadAttachment(
      'code_sql',
      'SELECT user_id, COUNT(*)\nFROM orders\nGROUP BY user_id;',
    );
    expect(formatted).toContain('[工作台草稿板 · 代码 / SQL]');
    expect(formatted).toContain('1 | SELECT user_id, COUNT(*)');
    expect(formatted).toContain('2 | FROM orders');
    expect(formatted).toContain('3 | GROUP BY user_id;');
  });
});
