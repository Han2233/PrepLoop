import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { FlowDiagram } from '@/lib/flow-diagram';
import { FlowFigure, FlowGraphic } from './flow-graphic';

const diagram: FlowDiagram = {
  kind: 'flow',
  direction: 'right',
  nodes: [
    { id: 'intake', label: '收到需求', role: 'event' },
    { id: 'fast', label: '快速通道', role: 'step' },
    { id: 'review', label: '评审通道', role: 'decision' },
  ],
  edges: [
    { from: 'intake', to: 'fast', label: '低风险' },
    { from: 'intake', to: 'review', label: '高风险' },
  ],
  branches: [
    { id: 'fast_path', label: '低风险分支', activeIds: ['intake', 'fast'], note: '跳过同步评审' },
    { id: 'review_path', label: '高风险分支', activeIds: ['intake', 'review'] },
  ],
  caption: '按风险等级走不同审批路径。',
};

it('renders branch toggle pills above the flow SVG when branches are present', () => {
  const html = renderToStaticMarkup(<FlowFigure diagram={diagram} />);
  expect(html).toContain('切换分支路径');
  expect(html).toContain('全部路径');
  expect(html).toContain('低风险分支');
  expect(html).toContain('高风险分支');
});

it('highlights active nodes and dims inactive nodes when activeIds are provided', () => {
  const html = renderToStaticMarkup(
    <FlowGraphic
      diagram={diagram}
      direction="right"
      label={diagram.caption}
      activeIds={new Set(['intake', 'fast'])}
    />,
  );
  expect(html).toContain('data-node="fast" aria-current="true"');
  expect(html).toContain('data-node="review" opacity="0.32"');
});
