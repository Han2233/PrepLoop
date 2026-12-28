import { LessonChart } from '@/components/lessons/lesson-chart';
import { LessonCapacity } from '@/components/lessons/lesson-capacity';
import { LessonEventOrder } from '@/components/lessons/lesson-event-order';
import { LessonDiagramFigure } from '@/components/lessons/lesson-diagram-figure';
import { LessonLayoutComparison } from '@/components/lessons/lesson-layout-comparison';
import { FlowFigure } from '@/components/lessons/flow-graphic';
import { SequenceFigure } from '@/components/lessons/sequence-graphic';
import { BudgetSimulator } from '@/components/lessons/simulators/budget-simulator';
import { InterleavingSimulator } from '@/components/lessons/simulators/interleaving-simulator';
import { PipelineProbe } from '@/components/lessons/simulators/pipeline-probe';
import { currentDiagram, type LessonDiagram } from '@/lib/lesson';

export function LessonVisual({ diagram: stored }: { diagram: LessonDiagram }) {
  const diagram = currentDiagram(stored);
  if (!diagram) return null;
  if (diagram.kind === 'flow') return <FlowFigure diagram={diagram} />;
  if (diagram.kind === 'sequence') return <SequenceFigure diagram={diagram} />;
  const caption =
    diagram.kind === 'capacity'
      ? '初始演示（每期处理上限 ' + diagram.capacity + '）　' + diagram.caption
      : diagram.kind === 'interleaving' ||
          diagram.kind === 'budget_sim' ||
          diagram.kind === 'pipeline_probe'
        ? diagram.caption || diagram.title
        : diagram.caption;
  return (
    <LessonDiagramFigure width={800} caption={caption}>
      {diagram.kind === 'capacity' && <LessonCapacity diagram={diagram} />}
      {diagram.kind === 'event_order' && <LessonEventOrder diagram={diagram} />}
      {diagram.kind === 'interleaving' && <InterleavingSimulator diagram={diagram} />}
      {diagram.kind === 'budget_sim' && <BudgetSimulator diagram={diagram} />}
      {diagram.kind === 'pipeline_probe' && <PipelineProbe diagram={diagram} />}
      {diagram.kind === 'chart' && <LessonChart diagram={diagram} />}
      {diagram.kind === 'layout_comparison' && <LessonLayoutComparison diagram={diagram} />}
    </LessonDiagramFigure>
  );
}
