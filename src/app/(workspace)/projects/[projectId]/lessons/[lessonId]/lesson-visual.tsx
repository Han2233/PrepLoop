import Image from 'next/image';
import { LessonChart } from '@/components/lessons/lesson-chart';
import { LessonCapacity } from '@/components/lessons/lesson-capacity';
import { LessonEventOrder } from '@/components/lessons/lesson-event-order';
import { LessonDiagramFigure } from '@/components/lessons/lesson-diagram-figure';
import { LessonLayoutComparison } from '@/components/lessons/lesson-layout-comparison';
import type { LessonDiagram } from '@/lib/lesson';
import { lessonDiagramRenderer } from '@/server/domain/lesson-diagram';

export async function LessonVisual({ diagram }: { diagram: LessonDiagram }) {
  if (diagram.kind === 'mermaid') {
    const svg = (await lessonDiagramRenderer())(diagram.code);
    const dimensions = svg?.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
    if (!svg || !dimensions) return null;
    const width = Math.ceil(Number(dimensions[1]));
    return (
      <LessonDiagramFigure width={width} caption={diagram.caption}>
        <Image
          unoptimized
          className="block h-auto w-full"
          src={'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64')}
          width={width}
          height={Math.ceil(Number(dimensions[2]))}
          alt={diagram.caption}
        />
      </LessonDiagramFigure>
    );
  }
  return (
    <LessonDiagramFigure
      width={800}
      caption={
        diagram.kind === 'capacity'
          ? '初始演示（每期处理上限 ' + diagram.capacity + '）　' + diagram.caption
          : diagram.caption
      }
    >
      {diagram.kind === 'capacity' && <LessonCapacity diagram={diagram} />}
      {diagram.kind === 'event_order' && <LessonEventOrder diagram={diagram} />}
      {diagram.kind === 'chart' && <LessonChart diagram={diagram} />}
      {diagram.kind === 'layout_comparison' && <LessonLayoutComparison diagram={diagram} />}
    </LessonDiagramFigure>
  );
}
