import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { SequenceDiagram } from '@/lib/flow-diagram';
import { SequenceFigure, SequenceGraphic } from './sequence-graphic';

const diagram: SequenceDiagram = {
  kind: 'sequence',
  participants: [
    { id: 'user', label: '用户', role: 'person' },
    { id: 'desk', label: '服务台', role: 'service' },
    { id: 'expert', label: '专家组', role: 'service' },
  ],
  messages: [
    { from: 'user', to: 'desk', text: '提交工单' },
    { from: 'desk', to: 'user', text: '直接答复', reply: true },
    { from: 'desk', to: 'expert', text: '升级排查' },
  ],
  branches: [
    { id: 'direct', label: '一线直解', activeIds: ['1', '2'], note: '无需升级专家组' },
    { id: 'escalate', label: '升级处理', activeIds: ['1', '3'] },
  ],
  caption: '不同问题在服务台分流。',
};

it('renders branch toggle pills above the sequence SVG when branches are present', () => {
  const html = renderToStaticMarkup(<SequenceFigure diagram={diagram} />);
  expect(html).toContain('切换分支路径');
  expect(html).toContain('全部路径');
  expect(html).toContain('一线直解');
  expect(html).toContain('升级处理');
});

it('highlights active sequence messages and dims inactive messages when activeIds are provided', () => {
  const html = renderToStaticMarkup(
    <SequenceGraphic diagram={diagram} label={diagram.caption} activeIds={new Set(['1', '2'])} />,
  );
  expect(html).toContain('data-message="0" aria-current="true"');
  expect(html).toContain('data-message="1" aria-current="true"');
  expect(html).toContain('data-message="2" opacity="0.28"');
});
