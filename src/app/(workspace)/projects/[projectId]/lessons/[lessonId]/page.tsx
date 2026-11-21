import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BookOpen, ChevronDown, ExternalLink, ListChecks } from 'lucide-react';
import { z } from 'zod';
import { PracticePreview } from '@/components/lessons/practice-preview';
import { Card } from '@/components/ui/card';
import { reviewPath } from '@/lib/review-detail';
import { lessonDiagramRenderer } from '@/server/domain/lesson-diagram';
import { requireOwner } from '@/server/next/auth';
import { readLesson } from '@/server/services/lessons';

export default async function LessonPage({
  params,
}: PageProps<'/projects/[projectId]/lessons/[lessonId]'>) {
  const ctx = await requireOwner();
  const ids = z.strictObject({ projectId: z.uuid(), lessonId: z.uuid() }).safeParse(await params);
  if (!ids.success) notFound();
  const row = await readLesson(ctx, ids.data.projectId, ids.data.lessonId);
  if (!row) notFound();
  const { content, retrieval, source } = row;
  const render = await lessonDiagramRenderer();
  const sources = retrieval.hits
    .map((hit, i) => ({ ...hit, number: i + 1 }))
    .filter((hit) => content.sourcePassageIds.includes(hit.passageId));
  return (
    <article className="mx-auto grid w-full max-w-[760px] min-w-0 gap-5">
      <header className="grid gap-3">
        <p className="text-meta text-primary-soft-foreground flex items-center gap-2">
          <BookOpen aria-hidden className="size-4" />
          {source.kind === 'finding' ? '复盘后的短课' : '面试准备短课'}
        </p>
        <h1 className="text-heading font-semibold">{content.title}</h1>
        <ul className="text-body text-muted-foreground grid list-disc gap-1 pl-5">
          {content.objectives.map((o, i) => (
            <li key={i}>{o}</li>
          ))}
        </ul>
        <nav
          aria-label="短课内容"
          className="text-meta text-primary-soft-foreground flex flex-wrap gap-4"
        >
          <a href="#lesson-diagram">看图示</a>
          <a href="#practice">做课后练习</a>
          {source.kind === 'finding' && (
            <Link href={reviewPath(row.projectId, source.reviewId) + '#f-' + source.findingId}>
              查看原回答
            </Link>
          )}
        </nav>
      </header>
      {content.steps.map((step) => {
        const svg = step.diagram && render(step.diagram.code);
        const dimensions = svg?.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
        const firstDiagram = content.steps.find((s) => s.diagram)?.id === step.id;
        return (
          <Card key={step.id} className="grid min-w-0 gap-4">
            <h2 className="text-title font-semibold">{step.title}</h2>
            <p className="text-body leading-relaxed whitespace-pre-line">{step.body}</p>
            {step.diagram && svg && dimensions && (
              <figure
                id={firstDiagram ? 'lesson-diagram' : undefined}
                className="grid min-w-0 gap-2"
              >
                <div className="rounded-item border-border overflow-x-auto border">
                  <Image
                    unoptimized
                    className="mx-auto block h-auto max-w-none"
                    src={'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64')}
                    width={Math.ceil(Number(dimensions[1]))}
                    height={Math.ceil(Number(dimensions[2]))}
                    alt={step.diagram.caption}
                  />
                </div>
                <figcaption className="text-meta text-muted-foreground">
                  {step.diagram.caption}
                </figcaption>
              </figure>
            )}
            <details className="group text-meta">
              <summary className="text-muted-foreground hover:text-foreground flex w-fit cursor-pointer list-none items-center gap-1.5 py-1 font-medium">
                讲解词
                <ChevronDown aria-hidden className="size-4 group-open:rotate-180" />
              </summary>
              <p className="mt-2 leading-relaxed whitespace-pre-line">{step.narration}</p>
            </details>
            {step.check && (
              <section className="grid gap-2">
                <h3 className="text-meta font-semibold">随堂题</h3>
                <PracticePreview question={step.check} />
              </section>
            )}
            {step.sourcePassageIds.length > 0 && (
              <div className="text-caption text-muted-foreground flex flex-wrap gap-2">
                {step.sourcePassageIds.map((id) => {
                  const n = sources.find((s) => s.passageId === id)!.number;
                  return (
                    <a key={id} className="underline underline-offset-2" href={'#source-' + n}>
                      资料 {n}
                    </a>
                  );
                })}
              </div>
            )}
          </Card>
        );
      })}
      <Card id="practice" className="grid gap-3">
        <h2 className="text-title flex items-center gap-2 font-semibold">
          <ListChecks aria-hidden className="size-5" />
          课后练习
        </h2>
        {content.practice.map((q, i) => (
          <PracticePreview key={i} question={q} />
        ))}
      </Card>
      {sources.length > 0 && (
        <Card className="grid gap-3">
          <h2 className="text-title font-semibold">参考资料</h2>
          {sources.map((s) => (
            <div key={s.passageId} id={'source-' + s.number} className="grid gap-1">
              <a
                href={s.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="text-meta text-primary-soft-foreground inline-flex w-fit items-baseline gap-1"
              >
                {s.number}. {s.sourceTitle}
                <ExternalLink className="size-3" aria-hidden />
              </a>
              <blockquote className="text-meta text-muted-foreground leading-relaxed">
                {s.text}
              </blockquote>
            </div>
          ))}
        </Card>
      )}
    </article>
  );
}
