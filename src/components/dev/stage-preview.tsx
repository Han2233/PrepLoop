import type { StageStep } from '@/lib/classroom-player';
import type { FlowDiagram } from '@/lib/flow-diagram';
import { FlowFigure } from '../lessons/flow-graphic';
import { LessonReader } from '../lessons/lesson-reader';

// A fictional two-step lesson for reviewing the stage layout; narration requests fail without a
// signed-in lesson, so the preview also shows the silent reading-time fallback.
const steps: StageStep[] = [
  {
    id: 'step-1',
    title: '先看旧值从哪里回来',
    narration:
      '读请求先在缓存里没找到价格，就去数据库读到了 18 元。注意它拿到旧值之后暂停了一下，这一停决定了后面会发生什么。',
    questionFirst: false,
    interactive: false,
  },
  {
    id: 'step-2',
    title: '删除之后为什么还会读到旧值',
    narration:
      '写请求提交 20 元并删除缓存后，暂停的读请求才把 18 元写回去，后面的请求就又读到了旧值。',
    questionFirst: false,
    interactive: false,
  },
];

const flow: FlowDiagram = {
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
  caption: '旧值可能在删除之后被写回。',
};

export function StagePreview() {
  return (
    <div className="p-4 sm:p-5">
      <LessonReader
        chapters={steps.map(({ id, title }) => ({ id, title }))}
        at={0}
        steps={steps}
        target={{
          projectId: '00000000-0000-4000-8000-000000000000',
          lessonId: '00000000-0000-4000-8000-000000000000',
        }}
        rate={1}
        practiceEnabled={false}
        visual={<FlowFigure diagram={flow} />}
        sources={null}
        panel={
          <p className="text-body leading-relaxed">
            正文留在这里，供不想听讲解的人安静阅读：读请求在缓存未命中后从数据库读到 18
            元，若在回填前暂停，写请求的提交和删除可能都发生在回填之前。
          </p>
        }
        chat={<p className="text-meta text-muted-foreground">课堂问答显示在这里。</p>}
      />
    </div>
  );
}
