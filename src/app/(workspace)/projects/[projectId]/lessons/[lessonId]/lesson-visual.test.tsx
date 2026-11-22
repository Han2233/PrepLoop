import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { LessonVisual } from './lesson-visual';

it('renders the initial queue and its reference curve in the classroom before any interaction', async () => {
  const view = await LessonVisual({
    diagram: {
      kind: 'capacity',
      period: '班次',
      unit: '份',
      capacity: 1,
      referenceCapacity: 3,
      queueLimit: 2,
      arrivals: [3, 1],
      caption: '试一试每班的处理量。',
    },
  });
  const html = renderToStaticMarkup(view);
  expect(html).toContain('type="range"');
  expect(html).toContain('当前容量 1');
  expect(html).toContain('对照容量 3');
  expect(html.match(/<polyline /g)).toHaveLength(2);
  expect(html).toContain('期末等待');
  expect(html).toContain('恢复初始容量');
  expect(html).toContain('初始演示（每期处理上限 1）');
});

it('renders each visible state and offers a button for learners who cannot drag', async () => {
  const html = renderToStaticMarkup(
    await LessonVisual({
      diagram: {
        kind: 'event_order',
        slots: [{ id: 'ticket', label: '通知上的时间', initial: '未填' }],
        events: [
          { op: 'set', label: '写入周一', target: 'ticket', value: '周一' },
          { op: 'set', label: '写入周五', target: 'ticket', value: '周五' },
        ],
        caption: '比较最终的通知时间。',
      },
    }),
  );
  expect(html).toContain('初始状态');
  expect(html).toContain('交换先后');
  expect(html.match(/draggable="true"/g)).toHaveLength(2);
  expect(html).toContain('通知上的时间为周五');
});
