import type { FlowDiagram, SequenceDiagram } from '@/lib/flow-diagram';
import { currentDiagram } from '@/lib/lesson';
import { FlowFigure } from '../lessons/flow-graphic';
import { SequenceFigure } from '../lessons/sequence-graphic';

// Fictional examples for reviewing the drawing, not lesson content.
const flow: FlowDiagram = {
  kind: 'flow',
  direction: 'right',
  nodes: [
    { id: 'order', label: '用户提交订单', role: 'person' },
    { id: 'service', label: '订单服务', role: 'service' },
    { id: 'db', label: '写入订单库', detail: '事务已提交', role: 'store' },
    { id: 'deleted', label: '删除成功？', role: 'decision' },
    { id: 'retry', label: '补偿队列', detail: '稍后重试删除', role: 'queue' },
    { id: 'fresh', label: '后续读取新值', role: 'outcome' },
  ],
  edges: [
    { from: 'order', to: 'service' },
    { from: 'service', to: 'db' },
    { from: 'db', to: 'deleted', label: '删除缓存' },
    { from: 'deleted', to: 'fresh', label: '是' },
    { from: 'deleted', to: 'retry', label: '否', dashed: true },
    { from: 'retry', to: 'fresh', label: '重试成功' },
  ],
  caption: '删除失败时，补偿队列让旧值最终失效。',
};

const sequence: SequenceDiagram = {
  kind: 'sequence',
  participants: [
    { id: 'writer', label: '写请求', role: 'person' },
    { id: 'reader', label: '读请求', role: 'person' },
    { id: 'cache', label: '缓存', role: 'store' },
    { id: 'db', label: '数据库', role: 'store' },
  ],
  messages: [
    { from: 'reader', to: 'cache', text: '查价格，未命中' },
    { from: 'reader', to: 'db', text: '读价格' },
    { from: 'db', to: 'reader', text: '返回 18 元', reply: true },
    { from: 'writer', to: 'db', text: '提交 20 元' },
    { from: 'writer', to: 'cache', text: '删除价格键' },
    { from: 'reader', to: 'cache', text: '回填 18 元' },
  ],
  caption: '读请求拿到旧值后暂停，删除之后仍把旧值写回。',
};

const legacy = currentDiagram({
  kind: 'mermaid',
  code: 'flowchart TD\nA["查看预约"]\nB["查看确认时间"]\nC["通知客户"]\nA --> B\nB --> C',
  caption: '旧课保存的 Mermaid 源码，读取时换成同一套画法。',
});

const short: FlowDiagram = {
  kind: 'flow',
  direction: 'right',
  nodes: [
    { id: 'miss', label: '读请求未命中', role: 'event' },
    { id: 'db', label: '从数据库读到 18 元', role: 'store' },
    { id: 'fill', label: '把 18 元回填缓存', detail: '可能晚于删除' },
  ],
  edges: [
    { from: 'miss', to: 'db' },
    { from: 'db', to: 'fill', label: '暂停后' },
  ],
  caption: '放得下时按从左到右画。',
};

export function DiagramPreview() {
  return (
    <div className="grid gap-6 p-4 sm:p-5">
      <FlowFigure diagram={short} />
      <FlowFigure diagram={flow} focus="deleted" />
      <SequenceFigure diagram={sequence} focus={5} />
      {legacy?.kind === 'flow' && <FlowFigure diagram={legacy} />}
    </div>
  );
}
