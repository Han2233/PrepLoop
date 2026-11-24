import { describe, expect, it } from 'vitest';
import type { AuthoredDiagram } from './lesson';
import { diagramView, splitSentences, stageSentences } from './narration-sentences';

const flow: AuthoredDiagram = {
  kind: 'flow',
  direction: 'right',
  nodes: [
    { id: 'miss', label: '读请求未命中' },
    { id: 'db', label: '读到 18 元' },
    { id: 'fill', label: '回填缓存' },
  ],
  edges: [
    { from: 'miss', to: 'db' },
    { from: 'db', to: 'fill' },
  ],
  caption: '旧值被写回。',
};
const sequence: AuthoredDiagram = {
  kind: 'sequence',
  participants: [
    { id: 'r', label: '读请求' },
    { id: 'c', label: '缓存' },
  ],
  messages: [
    { from: 'r', to: 'c', text: '查价格' },
    { from: 'c', to: 'r', text: '未命中', reply: true },
    { from: 'r', to: 'c', text: '回填 18 元' },
  ],
  caption: '读请求先查缓存。',
};

describe('splitSentences', () => {
  it('splits on sentence ends and line breaks and keeps short fragments with their sentence', () => {
    expect(splitSentences('先看读请求。它读到了 18 元！为什么？\n后来回填。')).toEqual([
      '先看读请求。',
      '它读到了 18 元！',
      '为什么？',
      '后来回填。',
    ]);
    expect(splitSentences('看这里。”好')).toEqual(['看这里。”好']);
    expect(splitSentences('没有句号的一句话')).toEqual(['没有句号的一句话']);
  });
});

describe('stageSentences', () => {
  it('keeps pointers that name real nodes or messages and drops the rest', () => {
    expect(
      stageSentences('先看未命中。再看数据库。最后回填。', ['miss', 'nowhere', null], flow),
    ).toEqual([
      { text: '先看未命中。', node: 'miss' },
      { text: '再看数据库。' },
      { text: '最后回填。' },
    ]);
    expect(stageSentences('先查。再回填。', ['1', '9'], sequence)).toEqual([
      { text: '先查。', message: 1 },
      { text: '再回填。' },
    ]);
    // Numbers the model writes for sequence messages count the same as their text form.
    expect(stageSentences('先查。再回填。', [3, 'db'], sequence)).toEqual([
      { text: '先查。', message: 3 },
      { text: '再回填。' },
    ]);
    expect(stageSentences('只有图。', ['db'], undefined)).toEqual([{ text: '只有图。' }]);
    expect(stageSentences('一句。两句。', undefined, flow)).toEqual([
      { text: '一句。' },
      { text: '两句。' },
    ]);
  });
});

describe('diagramView', () => {
  const sentences = stageSentences(
    '先看未命中。再看数据库。最后回填。',
    ['miss', 'db', 'fill'],
    flow,
  );

  it('reveals pointed nodes as the narration reaches them and shows everything when idle', () => {
    expect(diagramView(sentences, null, flow)).toEqual({});
    expect(diagramView(sentences, 0, flow)).toEqual({ visibleNodes: ['miss'], focusNode: 'miss' });
    expect(diagramView(sentences, 1, flow)).toEqual({
      visibleNodes: ['miss', 'db'],
      focusNode: 'db',
    });
    // Jumping straight to a later sentence gives the same picture as playing up to it.
    expect(diagramView(sentences, 2, flow)).toEqual({ focusNode: 'fill' });
    // Replaying the step from its first sentence starts from the opening picture again.
    expect(diagramView(sentences, 0, flow).visibleNodes).toEqual(['miss']);
  });

  // Shaped like a real lesson: the model pointed at some nodes only, and listed outcomes last.
  const longFlow: AuthoredDiagram = {
    kind: 'flow',
    direction: 'down',
    nodes: ['req', 'decr', 'ret', 'insert', 'fail', 'comp', 'done', 'soldout'].map((id) => ({
      id,
      label: id,
    })),
    edges: [{ from: 'req', to: 'decr' }],
    caption: '插单失败后补库存。',
  };

  it('shows every node up to the furthest one reached, in the order the lesson lists them', () => {
    const lines = stageSentences(
      '先扣库存。看返回值。插单失败。事务管不到缓存。补回库存。',
      ['decr', 'ret', 'fail', null, 'comp'],
      longFlow,
    );
    const visible = (i: number) => diagramView(lines, i, longFlow).visibleNodes;
    expect(visible(0)).toEqual(['req', 'decr']);
    expect(visible(1)).toEqual(['req', 'decr', 'ret']);
    // Reaching "fail" also shows the step before it that no sentence named.
    expect(visible(2)).toEqual(['req', 'decr', 'ret', 'insert', 'fail']);
    // A sentence without a pointer keeps the picture and highlights nothing.
    expect(diagramView(lines, 3, longFlow)).toEqual({ visibleNodes: visible(2) });
    // The last sentence shows the outcomes no sentence pointed at.
    expect(diagramView(lines, 4, longFlow)).toEqual({ focusNode: 'comp' });
  });

  it('keeps what an earlier sentence revealed when a later one points back', () => {
    const lines = stageSentences(
      '看失败。回到返回值。再看补偿。',
      ['fail', 'ret', 'comp'],
      longFlow,
    );
    expect(diagramView(lines, 1, longFlow)).toEqual({
      visibleNodes: ['req', 'decr', 'ret', 'insert', 'fail'],
      focusNode: 'ret',
    });
  });

  it('shows the nodes leading up to the first pointer before it is reached', () => {
    const lines = stageSentences('先说背景。看返回值。补回库存。', [null, 'ret', 'comp'], longFlow);
    expect(diagramView(lines, 0, longFlow)).toEqual({ visibleNodes: ['req', 'decr'] });
  });

  it('shows the whole diagram when no sentence points at it or there is one sentence', () => {
    expect(diagramView(stageSentences('一句。两句。', [null, null], flow), 0, flow)).toEqual({});
    expect(diagramView(stageSentences('看数据库。', ['db'], flow), 0, flow)).toEqual({
      focusNode: 'db',
    });
  });

  it('shows messages up to the furthest one reached and all of them on the last sentence', () => {
    const twelve: AuthoredDiagram = {
      ...sequence,
      messages: Array.from({ length: 12 }, (_, i) => ({ from: 'r', to: 'c', text: '第' + i })),
    };
    const lines = stageSentences(
      '两人下单。给甲扣库存。给乙扣，回补，售罄。',
      ['1', '4', '6'],
      twelve,
    );
    expect(diagramView(lines, 0, twelve)).toEqual({ visibleMessages: 1, focusMessage: 0 });
    expect(diagramView(lines, 1, twelve)).toEqual({ visibleMessages: 4, focusMessage: 3 });
    // Messages after the last pointer would otherwise never show while the step plays.
    expect(diagramView(lines, 2, twelve)).toEqual({ focusMessage: 5 });
    const led = stageSentences('先看第二条。再看第三条。最后。', ['2', '3', null], sequence);
    expect(diagramView(led, 0, sequence)).toEqual({ visibleMessages: 2, focusMessage: 1 });
    expect(diagramView(stageSentences('无指向。', [null], sequence), 0, sequence)).toEqual({});
  });
});
