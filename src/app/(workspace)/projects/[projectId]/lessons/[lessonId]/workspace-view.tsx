import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, BookOpen, ChevronDown, ExternalLink } from 'lucide-react';
import { JobProgress } from '@/components/common/job-progress';
import { RefreshWhilePending } from '@/components/common/refresh-while-pending';
import { LessonReader } from '@/components/lessons/lesson-reader';
import { CompleteCourse, CoursePractice } from '@/components/lessons/course-practice';
import { ClassroomChat } from '@/components/lessons/classroom-chat';
import { StepQuestion } from '@/components/lessons/step-question';
import { StepNarration } from '@/components/lessons/step-narration';
import { StartLesson } from '@/components/lessons/start-lesson';
import { Card } from '@/components/ui/card';
import { reviewPath } from '@/lib/review-detail';
import { type LessonSource } from '@/lib/lesson';
import { lessonDiagramRenderer } from '@/server/domain/lesson-diagram';
import type { lessonWorkspace } from '@/server/services/lesson-workspace';
import { completeAction, practiceAction, submitLessonAnswer } from './actions';

type Workspace = NonNullable<Awaited<ReturnType<typeof lessonWorkspace>>>;
type ViewProps = { projectId: string; lessonId: string };

function Origin({ projectId, source }: { projectId: string; source: LessonSource }) {
  return (
    <Link
      className="text-meta text-primary-soft-foreground inline-flex min-h-6 w-fit items-center gap-1.5"
      href={
        source.kind === 'finding'
          ? reviewPath(projectId, source.reviewId) + '#f-' + source.findingId
          : '/projects/' + projectId + '#preparation'
      }
    >
      <ArrowLeft aria-hidden className="size-4" />
      {source.kind === 'finding' ? '返回复盘原话' : '返回准备清单'}
    </Link>
  );
}

export function LessonGenerationStatus({
  projectId,
  view,
}: {
  projectId: string;
  view: Extract<Workspace, { kind: 'job' }>;
}) {
  const retry = <StartLesson projectId={projectId} source={view.source} label="重新生成" />;
  return (
    <Card className="mx-auto grid w-full max-w-[720px] gap-4">
      <Origin projectId={projectId} source={view.source} />
      <h1 className="text-heading font-semibold">生成短课</h1>
      {view.status === 'failed' ? (
        <JobProgress
          status="failed"
          step="短课生成失败"
          reason={
            view.error === 'lesson_inputs_changed'
              ? '课程资料已更新，请重新生成。'
              : '这次没有生成完整的短课，请重新生成。'
          }
          action={retry}
        />
      ) : (
        <>
          <JobProgress
            status={view.status}
            step={view.status === 'cancelled' ? '短课生成已取消' : '正在准备讲解、图示和练习'}
            action={view.status === 'cancelled' && retry}
          />
          {view.status !== 'cancelled' && <RefreshWhilePending />}
        </>
      )}
    </Card>
  );
}

export async function LessonContent({
  projectId,
  lessonId,
  selected,
  view,
}: ViewProps & { selected?: string | string[]; view: Extract<Workspace, { kind: 'ready' }> }) {
  const { content, retrieval, source } = view.course;
  const sources = retrieval.hits
    .map((hit, i) => ({ ...hit, number: i + 1 }))
    .filter((hit) => content.sourcePassageIds.includes(hit.passageId));
  const chapters = [
    ...content.steps.map(({ id, title }) => ({ id, title })),
    { id: 'practice', title: '课后自测' },
  ];
  const at = selected === undefined ? 0 : chapters.findIndex((chapter) => chapter.id === selected);
  if (at < 0) notFound();
  const step = content.steps[at];
  const courseTarget = { projectId, lessonId };
  let panel;
  if (step) {
    const target = { projectId, lessonId, stepId: step.id };
    const svg = step.diagram && (await lessonDiagramRenderer())(step.diagram.code);
    const dimensions = svg?.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
    panel = (
      <>
        <p className="text-body leading-relaxed whitespace-pre-line">{step.body}</p>
        {step.diagram && svg && dimensions && (
          <figure id="lesson-diagram" className="grid min-w-0 gap-2">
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
        <div className="flex flex-wrap items-start gap-3">
          <StepNarration target={target} />
          <details className="group text-meta min-w-0 flex-1">
            <summary className="text-muted-foreground hover:text-foreground flex min-h-8 w-fit cursor-pointer list-none items-center gap-1.5 font-medium">
              讲解词
              <ChevronDown aria-hidden className="size-4 group-open:rotate-180" />
            </summary>
            <p className="mt-2 leading-relaxed whitespace-pre-line">{step.narration}</p>
          </details>
        </div>
        {step.sourcePassageIds.length > 0 && (
          <div className="text-caption text-muted-foreground flex flex-wrap gap-3">
            {sources
              .filter((s) => step.sourcePassageIds.includes(s.passageId))
              .map((s) => (
                <a
                  key={s.passageId}
                  href={'#source-' + s.number}
                  className="underline underline-offset-2"
                >
                  资料 {s.number}
                </a>
              ))}
          </div>
        )}
        {step.check && (
          <StepQuestion
            question={step.check}
            initial={view.answers[step.id]}
            action={submitLessonAnswer.bind(null, target)}
          />
        )}
      </>
    );
  } else {
    panel = (
      <div id="practice" className="grid gap-3">
        {content.practice.map((q, i) => (
          <CoursePractice
            key={i}
            question={q}
            itemIndex={i}
            attempts={view.attempts.filter((a) => a.itemIndex === i)}
            submit={practiceAction.bind(null, courseTarget)}
          />
        ))}
        <CompleteCourse
          completed={view.completed}
          submit={completeAction.bind(null, courseTarget)}
        />
      </div>
    );
  }
  return (
    <article className="mx-auto grid w-full max-w-[1060px] min-w-0 gap-4">
      <header className="grid max-w-[720px] gap-2">
        <Origin projectId={projectId} source={source} />
        <p className="text-caption text-muted-foreground flex items-center gap-1.5">
          <BookOpen aria-hidden className="size-4" />
          {source.kind === 'finding' ? '复盘后的短课' : '面试准备短课'}
          {sources.length === 0 ? ' · 根据岗位要点生成' : ''}
        </p>
        <h1 className="text-heading font-semibold">{content.title}</h1>
        <details className="group text-meta text-muted-foreground">
          <summary className="flex min-h-6 w-fit cursor-pointer list-none items-center gap-1.5">
            学习目标
            <ChevronDown aria-hidden className="size-4 group-open:rotate-180" />
          </summary>
          <ul className="mt-1 grid list-disc gap-1 pl-5">
            {content.objectives.map((o, i) => (
              <li key={i}>{o}</li>
            ))}
          </ul>
        </details>
      </header>
      <LessonReader
        chapters={chapters}
        at={at}
        panel={panel}
        chat={
          <ClassroomChat
            key={lessonId + chapters[at]!.id}
            target={courseTarget}
            stepId={chapters[at]!.id}
            chapters={chapters}
            initial={view.chat}
            sources={sources.map(({ passageId, number }) => ({ passageId, number }))}
          />
        }
        firstDiagram={content.steps.find((s) => s.diagram)?.id}
        sources={
          sources.length > 0 && (
            <Card className="grid gap-3">
              <h2 className="text-title font-semibold">参考资料</h2>
              {sources.map((s) => (
                <div id={'source-' + s.number} key={s.passageId} className="grid gap-1">
                  <a
                    href={s.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-meta text-primary-soft-foreground inline-flex w-fit items-baseline gap-1"
                  >
                    {s.number}. {s.sourceTitle}
                    <ExternalLink aria-hidden className="size-3" />
                  </a>
                  <blockquote className="text-meta text-muted-foreground leading-relaxed">
                    {s.text}
                  </blockquote>
                </div>
              ))}
            </Card>
          )
        }
      />
    </article>
  );
}
