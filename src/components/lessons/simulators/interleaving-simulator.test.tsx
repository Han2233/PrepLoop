import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { InterleavingDiagram } from '@/lib/interactive-lesson';
import { InterleavingSimulator } from './interleaving-simulator';

const spec: InterleavingDiagram = {
  kind: 'interleaving',
  title: '双渠道同时更新活动名额',
  actors: ['渠道 A', '渠道 B'],
  initialState: { 剩余名额: '1', 状态: '开放' },
  schedules: [
    {
      id: 'safe',
      label: '顺序执行',
      summary: '先完成扣减再读取，避免超发。',
      steps: [
        { actor: 0, action: '检查名额为 1', stateChanges: {} },
        { actor: 0, action: '扣减名额并关闭', stateChanges: { 剩余名额: '0', 状态: '已满' } },
        { actor: 1, action: '读取到已满并停止', stateChanges: {} },
      ],
    },
    {
      id: 'race',
      label: '交错执行',
      summary: '两边同时读到 1，导致重复扣减。',
      steps: [
        { actor: 0, action: '检查名额为 1', stateChanges: {} },
        { actor: 1, action: '同时检查名额为 1', stateChanges: {} },
        {
          actor: 1,
          action: '写入 -1',
          stateChanges: { 剩余名额: '-1', 状态: '超发' },
          anomaly: '发生超发异常。',
        },
      ],
    },
  ],
  caption: '',
};

it('renders schedule toggles, actors, state diff, and completion status', () => {
  const html = renderToStaticMarkup(<InterleavingSimulator diagram={spec} />);
  expect(html).toContain('双渠道同时更新活动名额');
  expect(html).toContain('顺序执行');
  expect(html).toContain('交错执行');
  expect(html).toContain('渠道 A');
  expect(html).toContain('渠道 B');
  expect(html).toContain('剩余名额：1 → 0');
  expect(html).toContain('未触发状态异常');
});
