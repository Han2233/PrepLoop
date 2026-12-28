import { describe, expect, it } from 'vitest';
import {
  flowDiagramSchema,
  parseLegacyMermaid,
  sequenceDiagramSchema,
  type FlowDiagram,
} from './flow-diagram';
import { currentDiagram } from './lesson';

const flow: FlowDiagram = {
  kind: 'flow',
  direction: 'right',
  nodes: [
    { id: 'read', label: '读请求未命中', role: 'event' },
    { id: 'db', label: '从数据库读到 18 元', role: 'store' },
    { id: 'fill', label: '回填缓存', detail: '可能发生在删除之后' },
  ],
  edges: [
    { from: 'read', to: 'db' },
    { from: 'db', to: 'fill', label: '暂停后', dashed: true },
  ],
  caption: '旧值可能在删除之后被写回。',
};

describe('flowDiagramSchema', () => {
  it('accepts connected nodes with distinct names', () => {
    expect(flowDiagramSchema.safeParse(flow).success).toBe(true);
  });

  it('accepts optional interactive branches referencing declared nodes or edges', () => {
    const withBranches: FlowDiagram = {
      ...flow,
      branches: [
        { id: 'happy', label: '正常路径', activeIds: ['read', 'db'], note: '未触发延迟回填' },
        { id: 'stale', label: '异常回填', activeIds: ['read', 'db', 'fill', 'db>fill'] },
      ],
    };
    expect(flowDiagramSchema.safeParse(withBranches).success).toBe(true);

    const invalid = {
      ...flow,
      branches: [{ id: 'bad', label: '未知路径', activeIds: ['missing_node'] }],
    };
    expect(flowDiagramSchema.safeParse(invalid).error?.issues.map((i) => i.message)).toContain(
      'Branch activeIds must reference declared nodes or edges.',
    );
  });

  it('rejects edges to undeclared nodes, self loops, repeats and orphans', () => {
    const issues = (patch: Partial<typeof flow>) =>
      flowDiagramSchema.safeParse({ ...flow, ...patch }).error?.issues.map((i) => i.message);
    expect(issues({ edges: [...flow.edges, { from: 'db', to: 'cache' }] })).toContain(
      'Connect two different declared nodes, once per direction.',
    );
    expect(issues({ edges: [...flow.edges, { from: 'db', to: 'db' }] })).toContain(
      'Connect two different declared nodes, once per direction.',
    );
    expect(issues({ edges: [...flow.edges, { from: 'read', to: 'db' }] })).toContain(
      'Connect two different declared nodes, once per direction.',
    );
    expect(issues({ edges: [flow.edges[0]!] })).toContain('Connect every node to the diagram.');
    expect(
      issues({
        nodes: [...flow.nodes.slice(0, 2), { id: 'fill', label: '回填缓存' }, flow.nodes[0]!],
      }),
    ).toContain('Use distinct node ids and labels.');
  });
});

describe('sequenceDiagramSchema', () => {
  const sequence = {
    kind: 'sequence' as const,
    participants: [
      { id: 'reader', label: '读请求', role: 'person' as const },
      { id: 'cache', label: '缓存', role: 'store' as const },
    ],
    messages: [
      { from: 'reader', to: 'cache', text: '查价格' },
      { from: 'cache', to: 'reader', text: '未命中', reply: true },
      { from: 'reader', to: 'reader', text: '暂停' },
    ],
    caption: '读请求先查缓存。',
  };

  it('accepts ordered messages between declared participants, including self actions', () => {
    expect(sequenceDiagramSchema.safeParse(sequence).success).toBe(true);
  });

  it('accepts optional interactive branches referencing participants or message numbers', () => {
    const withBranches = {
      ...sequence,
      branches: [
        { id: 'hit', label: '直接命中', activeIds: ['reader', 'cache', '1'], note: '无需暂停等待' },
        { id: 'miss', label: '未命中分支', activeIds: ['1', '2', '3'] },
      ],
    };
    expect(sequenceDiagramSchema.safeParse(withBranches).success).toBe(true);

    const invalid = {
      ...sequence,
      branches: [{ id: 'bad', label: '越界消息', activeIds: ['99'] }],
    };
    expect(sequenceDiagramSchema.safeParse(invalid).error?.issues.map((i) => i.message)).toContain(
      'Branch activeIds must reference declared participants or message numbers.',
    );
  });

  it('rejects unknown endpoints and silent participants', () => {
    const unknown = { ...sequence, messages: [{ from: 'reader', to: 'db', text: '查询' }] };
    expect(sequenceDiagramSchema.safeParse(unknown).error?.issues.map((i) => i.message)).toContain(
      'Send messages only between declared participants.',
    );
    const silent = {
      ...sequence,
      participants: [...sequence.participants, { id: 'db', label: '数据库' }],
    };
    expect(sequenceDiagramSchema.safeParse(silent).error?.issues.map((i) => i.message)).toContain(
      'Every participant must send or receive a message.',
    );
  });
});

describe('parseLegacyMermaid', () => {
  it('reads the bounded flowchart dialect stored by earlier lessons', () => {
    expect(parseLegacyMermaid('flowchart LR\nA["写库"]\nB["删缓存"]\nA --> B')).toEqual({
      kind: 'flow',
      direction: 'right',
      nodes: [
        { id: 'A', label: '写库' },
        { id: 'B', label: '删缓存' },
      ],
      edges: [{ from: 'A', to: 'B' }],
    });
    expect(parseLegacyMermaid('flowchart TD\nA["甲"]\nB["乙"]\nA --> B')).toMatchObject({
      direction: 'down',
    });
  });

  it('reads sequence diagrams and marks dashed replies', () => {
    expect(
      parseLegacyMermaid(
        'sequenceDiagram\nparticipant R as 读者\nparticipant C as 缓存\nR->>C: 查询价格\nC-->>R: 返回旧值',
      ),
    ).toEqual({
      kind: 'sequence',
      participants: [
        { id: 'R', label: '读者' },
        { id: 'C', label: '缓存' },
      ],
      messages: [
        { from: 'R', to: 'C', text: '查询价格' },
        { from: 'C', to: 'R', text: '返回旧值', reply: true },
      ],
    });
  });

  it('gives up on anything outside the dialect instead of guessing', () => {
    for (const code of [
      'flowchart TD\nA --> B',
      'flowchart TD\nA["断开的节点"]',
      'sequenceDiagram\nparticipant R as 读者\nX->>R: 你好',
      'graph TD\nA["甲"]\nB["乙"]\nA --> B',
      'flowchart TD\nA["甲"]\nB["乙"]\nA --> B\nstyle A fill:#f00',
    ])
      expect(parseLegacyMermaid(code)).toBeNull();
  });

  it('keeps the stored caption when an old diagram is drawn again', () => {
    expect(
      currentDiagram({
        kind: 'mermaid',
        code: 'flowchart TD\nA["甲"]\nB["乙"]\nA --> B',
        caption: '旧图注',
      }),
    ).toMatchObject({ kind: 'flow', caption: '旧图注' });
    expect(currentDiagram({ kind: 'mermaid', code: 'pie', caption: '无法读取' })).toBeUndefined();
    expect(currentDiagram(flow)).toBe(flow);
  });
});
