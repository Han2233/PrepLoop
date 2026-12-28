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

it('draws flow diagrams from data, with a top-down copy for phones', () => {
  const html = renderToStaticMarkup(
    LessonVisual({
      diagram: {
        kind: 'flow',
        direction: 'right',
        nodes: [
          { id: 'miss', label: '读请求未命中', role: 'event' },
          { id: 'db', label: '从数据库读到 18 元', role: 'store' },
          { id: 'fill', label: '把 18 元回填缓存', detail: '发生在删除之后' },
        ],
        edges: [
          { from: 'miss', to: 'db' },
          { from: 'db', to: 'fill', label: '暂停后' },
        ],
        caption: '旧值可能在删除之后被写回。',
      },
    })!,
  );
  expect(html.match(/<svg[^>]*role="img"/g)).toHaveLength(2);
  expect(html).toContain('hidden py-3 @2xl:block');
  expect(html).toContain('py-3 @2xl:hidden');
  expect(html).toContain('从数据库读到 18 元');
  expect(html).toContain('发生在删除之后');
  expect(html).toContain('暂停后');
  expect(html).toContain('<title');
  expect(html).toContain('读请求未命中 到 从数据库读到 18 元');
  expect(html).not.toContain('mermaid');
});

it('numbers sequence messages and dashes replies', () => {
  const html = renderToStaticMarkup(
    LessonVisual({
      diagram: {
        kind: 'sequence',
        participants: [
          { id: 'reader', label: '读请求', role: 'person' },
          { id: 'cache', label: '缓存', role: 'store' },
        ],
        messages: [
          { from: 'reader', to: 'cache', text: '查价格' },
          { from: 'cache', to: 'reader', text: '返回旧值', reply: true },
        ],
        caption: '读请求先查缓存。',
      },
    })!,
  );
  expect(html).toContain('data-message="0"');
  expect(html).toContain('data-message="1"');
  expect(html).toContain('stroke-dasharray="5 4"');
  expect(html).toContain('1. 读请求 到 缓存：查价格');
});

it('redraws lessons saved with the former Mermaid source', () => {
  const html = renderToStaticMarkup(
    LessonVisual({
      diagram: {
        kind: 'mermaid',
        code: 'flowchart TD\nA["写库"]\nB["删缓存"]\nA --> B',
        caption: '写库后再删除缓存。',
      },
    })!,
  );
  expect(html).toContain('data-node="A"');
  expect(html).toContain('删缓存');
  expect(
    LessonVisual({ diagram: { kind: 'mermaid', code: 'pie', caption: '无法读取' } }),
  ).toBeNull();
});

it('dispatches interleaving, budget_sim, and pipeline_probe declarative simulators', () => {
  const interleavingHtml = renderToStaticMarkup(
    LessonVisual({
      diagram: {
        kind: 'interleaving',
        title: '双角色并行更新状态',
        actors: ['角色 A', '角色 B'],
        initialState: { 余量: '1' },
        schedules: [
          {
            id: 's1',
            label: '顺序',
            summary: '依次更新。',
            steps: [
              { actor: 0, action: '读取', stateChanges: {} },
              { actor: 0, action: '扣减', stateChanges: { 余量: '0' } },
              { actor: 1, action: '检查', stateChanges: {} },
            ],
          },
          {
            id: 's2',
            label: '交错',
            summary: '同时读取。',
            steps: [
              { actor: 0, action: '读取', stateChanges: {} },
              { actor: 1, action: '读取', stateChanges: {} },
              { actor: 1, action: '写入', stateChanges: { 余量: '-1' }, anomaly: '出现负值' },
            ],
          },
        ],
        caption: '',
      },
    })!,
  );
  expect(interleavingHtml).toContain('双角色并行更新状态');

  const budgetHtml = renderToStaticMarkup(
    LessonVisual({
      diagram: {
        kind: 'budget_sim',
        title: '资源与产出模拟',
        controls: [{ id: 'x', label: '投入', min: 1, max: 10, step: 1, defaultValue: 5 }],
        metrics: [
          {
            id: 'y',
            label: '产出',
            formula: { op: 'linear', base: 10, terms: [{ controlId: 'x', weight: 2 }] },
          },
        ],
        takeaway: '投入增加会线性提升产出。',
        caption: '',
      },
    })!,
  );
  expect(budgetHtml).toContain('资源与产出模拟');
  expect(budgetHtml).toContain('20');

  const probeHtml = renderToStaticMarkup(
    LessonVisual({
      diagram: {
        kind: 'pipeline_probe',
        title: '多环节异常排查',
        stages: [
          { id: 's1', label: '入口', role: '接收输入' },
          { id: 's2', label: '校验', role: '过滤异常' },
        ],
        scenarios: [
          {
            id: 'c1',
            label: '样本缺失',
            symptom: '下游未收到数据',
            culpritStageId: 's2',
            diagnosis: '校验规则过严导致全部过滤。',
            hops: [
              { stageId: 's1', status: 'ok', input: '100', output: '100' },
              { stageId: 's2', status: 'dropped', input: '100', output: '0' },
            ],
          },
        ],
        caption: '',
      },
    })!,
  );
  expect(probeHtml).toContain('多环节异常排查');
  expect(probeHtml).toContain('定位为问题环节');
});
