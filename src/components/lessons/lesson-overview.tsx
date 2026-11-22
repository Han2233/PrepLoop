import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { lessonPath, type Lesson } from '@/lib/lesson';
import { Card } from '../ui/card';

export function LessonOverview({
  lesson,
  projectId,
  lessonId,
}: {
  lesson: Lesson;
  projectId: string;
  lessonId: string;
}) {
  const href = lessonPath(projectId, lessonId);
  const questions = [
    ...lesson.steps.flatMap((s) => (s.check ? [s.check] : [])),
    ...lesson.practice,
  ];
  return (
    <article className="mx-auto grid w-full max-w-6xl gap-5">
      <header className="grid gap-2">
        <Link
          href={href}
          className="text-meta text-primary-soft-foreground flex w-fit items-center gap-1"
        >
          <ArrowLeft className="size-4" aria-hidden /> 进入课堂
        </Link>
        <h1 className="text-heading font-semibold">{lesson.title}</h1>
        {lesson.independentJudgment && (
          <p className="text-body max-w-3xl leading-relaxed">
            <span className="font-semibold">这节课想让你自己判断的事：</span>
            {lesson.independentJudgment}
          </p>
        )}
      </header>
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_1.4fr_1fr]">
        <Card className="grid min-w-0 gap-3">
          <h2 className="text-title font-semibold">
            {lesson.target ? '路线里的任务' : '学习目标'}
          </h2>
          {lesson.target && (
            <p className="text-body leading-relaxed whitespace-pre-line">
              {lesson.target.exercise}
            </p>
          )}
          {lesson.previousLesson && (
            <Link
              className="text-meta text-primary-soft-foreground w-fit"
              href={lessonPath(projectId, lesson.previousLesson.id) + '/overview'}
            >
              对照上一节 · {lesson.previousLesson.title}
            </Link>
          )}
          <ul className="text-meta text-muted-foreground grid list-disc gap-2 ps-5">
            {(lesson.target?.criteria ?? lesson.objectives).map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        </Card>
        <Card className="grid min-w-0 gap-4">
          <h2 className="text-title font-semibold">课堂怎样讲</h2>
          {lesson.steps.map((step, i) => (
            <section key={step.id} className="grid gap-2">
              <h3 className="text-body font-semibold">{step.title}</h3>
              <p className="text-body leading-relaxed whitespace-pre-line">{step.narration}</p>
              <Link
                className="text-meta text-primary-soft-foreground w-fit"
                href={href + '?step=' + encodeURIComponent(step.id) + '#lesson-step'}
              >
                回看第 {i + 1} 步{step.diagram ? '和图示' : ''}
              </Link>
            </section>
          ))}
        </Card>
        <Card className="grid min-w-0 gap-3">
          <h2 className="text-title font-semibold">实际选做题</h2>
          {questions.length ? (
            questions.map((q, i) => (
              <div key={i} className="grid gap-2">
                <p className="text-body leading-relaxed whitespace-pre-line">{q.prompt}</p>
                {q.kind === 'single_choice' && (
                  <ul className="text-meta grid list-disc gap-1 ps-5">
                    {q.options.map((o) => (
                      <li key={o}>{o}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))
          ) : (
            <p className="text-body leading-relaxed">这节课没有留题。看完讲解就可以结课。</p>
          )}
        </Card>
      </div>
    </article>
  );
}
