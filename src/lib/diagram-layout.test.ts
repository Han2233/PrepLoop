import { describe, expect, it } from 'vitest';
import {
  layoutFlow,
  layoutSequence,
  measureText,
  pickFlowDirection,
  rankFlow,
  wrapText,
} from './diagram-layout';

const overlaps = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('text measuring', () => {
  it('treats CJK glyphs as one em and Latin letters as narrower', () => {
    expect(measureText('缓存', 13)).toBe(26);
    expect(measureText('ab', 10)).toBeCloseTo(11);
  });

  it('wraps CJK anywhere, keeps Latin words whole and marks cut lines', () => {
    expect(wrapText('先提交数据库再删除缓存', 52, 13, 4)).toEqual([
      '先提交数',
      '据库再删',
      '除缓存',
    ]);
    expect(wrapText('Redis cache key', 64, 13, 4)).toEqual(['Redis', 'cache key']);
    const cut = wrapText('一二三四五六七八九十', 26, 13, 2);
    expect(cut).toHaveLength(2);
    expect(cut[1]!.endsWith('…')).toBe(true);
  });
});

describe('rankFlow', () => {
  it('layers by longest path and leaves cycles out of the ranking', () => {
    const { layers, back } = rankFlow({
      nodes: ['a', 'b', 'c', 'd'].map((id) => ({ id, label: id })),
      edges: [
        { from: 'a', to: 'b' },
        { from: 'b', to: 'c' },
        { from: 'a', to: 'c' },
        { from: 'c', to: 'd' },
        { from: 'd', to: 'b' },
      ],
    });
    expect(back).toEqual(new Set(['d>b']));
    expect(layers).toEqual([['a'], ['b'], ['c'], ['d']]);
  });

  it('orders a layer by where its parents sit to avoid crossings', () => {
    const { layers } = rankFlow({
      nodes: ['top', 'bottom', 'x', 'y'].map((id) => ({ id, label: id })),
      edges: [
        { from: 'top', to: 'y' },
        { from: 'bottom', to: 'x' },
      ],
    });
    expect(layers[1]).toEqual(['y', 'x']);
  });
});

describe('layoutFlow', () => {
  const diagram = {
    nodes: [
      { id: 'w', label: '写请求提交 20 元', role: 'event' as const },
      { id: 'd', label: '删除缓存键', detail: '删除可能失败' },
      { id: 'r', label: '读请求回填 18 元', role: 'store' as const },
      { id: 'e', label: '后续请求读到旧值', role: 'outcome' as const },
    ],
    edges: [
      { from: 'w', to: 'd' },
      { from: 'r', to: 'e', label: '删除之后' },
      { from: 'd', to: 'e' },
    ],
  };

  for (const direction of ['right', 'down'] as const)
    it(`places every node inside the canvas without overlap (${direction})`, () => {
      const layout = layoutFlow(diagram, direction);
      for (const node of layout.nodes) {
        expect(node.x).toBeGreaterThanOrEqual(0);
        expect(node.y).toBeGreaterThanOrEqual(0);
        expect(node.x + node.w).toBeLessThanOrEqual(layout.width);
        expect(node.y + node.h).toBeLessThanOrEqual(layout.height);
      }
      for (const [i, a] of layout.nodes.entries())
        for (const b of layout.nodes.slice(i + 1)) expect(overlaps(a, b)).toBe(false);
      expect(layout.edges).toHaveLength(3);
      expect(layout.edges.find((e) => e.label)?.label?.text).toBe('删除之后');
    });

  it('gives every box one width and grows height for details', () => {
    const layout = layoutFlow(diagram, 'right');
    expect(new Set(layout.nodes.map((n) => n.w)).size).toBe(1);
    const plain = layout.nodes.find((n) => n.id === 'w')!;
    const detailed = layout.nodes.find((n) => n.id === 'd')!;
    expect(detailed.h).toBeGreaterThan(plain.h);
  });

  it('routes a loop back around the boxes inside the canvas', () => {
    const layout = layoutFlow(
      {
        nodes: [
          { id: 'a', label: '提交' },
          { id: 'b', label: '校验' },
        ],
        edges: [
          { from: 'a', to: 'b' },
          { from: 'b', to: 'a', label: '退回' },
        ],
      },
      'right',
    );
    const numbers = layout.edges.flatMap((e) => e.path.match(/-?[\d.]+/g)!.map(Number));
    expect(Math.min(...numbers)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...numbers)).toBeLessThanOrEqual(Math.max(layout.width, layout.height));
  });
});

describe('layoutSequence', () => {
  it('keeps participants in order, messages top to bottom and labels clear of each other', () => {
    const layout = layoutSequence({
      participants: [
        { id: 'a', label: '写请求' },
        { id: 'c', label: '缓存' },
        { id: 'd', label: '数据库', role: 'store' },
      ],
      messages: [
        { from: 'a', to: 'd', text: '提交新价格 20 元，事务已经结束' },
        { from: 'a', to: 'c', text: '删除价格键' },
        { from: 'c', to: 'a', text: '删除成功', reply: true },
        { from: 'd', to: 'd', text: '写入日志' },
      ],
    });
    const centers = layout.participants.map((p) => p.center);
    expect(centers).toEqual([...centers].sort((x, y) => x - y));
    const ys = layout.messages.map((m) => m.y);
    expect(ys).toEqual([...ys].sort((x, y) => x - y));
    expect(layout.messages[2]).toMatchObject({ reply: true, x1: centers[1], x2: centers[0] });
    expect(layout.messages[3]).toMatchObject({ self: true });
    expect(layout.lifelineBottom).toBeLessThanOrEqual(layout.height);
    expect(layout.width).toBeGreaterThan(layout.participants.at(-1)!.x);
  });
});

describe('long edges and space', () => {
  const branch = {
    nodes: [
      { id: 'db', label: '写入订单库' },
      { id: 'check', label: '删除成功？', role: 'decision' as const },
      { id: 'retry', label: '补偿队列', role: 'queue' as const },
      { id: 'fresh', label: '后续读取新值', role: 'outcome' as const },
    ],
    edges: [
      { from: 'db', to: 'check' },
      { from: 'check', to: 'retry', label: '否' },
      { from: 'retry', to: 'fresh' },
      { from: 'check', to: 'fresh', label: '是' },
    ],
  };
  const sample = (path: string) => {
    const [x0, y0, x1, y1, x2, y2, x3, y3] = path.match(/-?[\d.]+/g)!.map(Number) as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    return Array.from({ length: 19 }, (_, k) => {
      const t = (k + 1) / 20;
      const u = 1 - t;
      return [
        u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
        u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
      ];
    });
  };

  for (const direction of ['down', 'right'] as const)
    it(`bends an edge that skips a row around the box it skips (${direction})`, () => {
      const layout = layoutFlow(branch, direction);
      const skip = layout.edges.find((e) => e.from === 'check' && e.to === 'fresh')!;
      const retry = layout.nodes.find((n) => n.id === 'retry')!;
      for (const [x, y] of sample(skip.path))
        expect(
          x! > retry.x && x! < retry.x + retry.w && y! > retry.y && y! < retry.y + retry.h,
        ).toBe(false);
      expect(skip.label?.text).toBe('是');
    });

  it('turns a long left-to-right chain top-down when it would not fit', () => {
    const chain = {
      nodes: ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, label: '步骤 ' + id })),
      edges: ['a>b', 'b>c', 'c>d', 'd>e'].map((pair) => {
        const [from, to] = pair.split('>') as [string, string];
        return { from, to };
      }),
    };
    expect(pickFlowDirection(chain, 'right', 720)).toBe('down');
    expect(
      pickFlowDirection(
        { ...chain, nodes: chain.nodes.slice(0, 2), edges: chain.edges.slice(0, 1) },
        'right',
        720,
      ),
    ).toBe('right');
    expect(pickFlowDirection(chain, 'down', 720)).toBe('down');
  });

  it('draws a compact sequence for phones', () => {
    const diagram = {
      participants: ['写请求', '读请求', '缓存', '数据库'].map((label, i) => ({
        id: 'p' + i,
        label,
      })),
      messages: [
        { from: 'p1', to: 'p2', text: '查价格，未命中' },
        { from: 'p0', to: 'p3', text: '提交 20 元' },
      ],
    };
    const wide = layoutSequence(diagram);
    const compact = layoutSequence(diagram, { compact: true });
    expect(compact.width).toBeLessThan(wide.width);
    expect(compact.width).toBeLessThanOrEqual(360);
  });
});
