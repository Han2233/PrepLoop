import { randomUUID } from 'node:crypto';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, BookOpen, ChevronDown, ExternalLink, RotateCcw, Sparkles } from 'lucide-react';
import { JobProgress } from '@/components/common/job-progress';
import { RefreshWhilePending } from '@/components/common/refresh-while-pending';
import { PrepareVariant } from '@/components/lessons/prepare-variant';
import { practiceDigest, recallTask } from '@/server/domain/lesson-recall';
import type { readLessonPractice } from '@/server/services/lesson-practice';
import { beginRetake } from '@/app/(workspace)/interviews/actions';
import { SubmitButton } from '@/components/common/submit-button';
import { QuickPractice } from '@/components/interviews/quick-practice';
import { canShowSolution, recallIndex, variantIndex } from '@/lib/classroom';
import { LessonVisual } from './lesson-visual';
import { DrillCardView } from '@/components/lessons/simulators/drill-card-view';
import { SpeakBackFinale } from '@/components/lessons/simulators/speak-back-finale';
import { PracticeSwitch } from '@/components/lessons/practice-switch';
import { LessonReader } from '@/components/lessons/lesson-reader';
import { CompleteCourse, CoursePractice } from '@/components/lessons/course-practice';
import { ClassroomChat } from '@/components/lessons/classroom-chat';
import { presentQuestion } from '@/components/lessons/question-presentation';
import { StepQuestion } from '@/components/lessons/step-question';
import { StartLesson } from '@/components/lessons/start-lesson';
import { ReviewNotes } from '@/components/lessons/review-notes';
import { LessonGenerationProgress } from '@/components/lessons/lesson-generation-progress';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { reviewPath } from '@/lib/review-detail';
import { currentDiagram, type Lesson, type LessonSource, type ReviewNote } from '@/lib/lesson';
import { stageSentences } from '@/lib/narration-sentences';
import type { StageStep } from '@/lib/classroom-player';
import { lessonFailureCopy, lessonFailureKind } from '@/lib/lesson-failure';
import { formatNames } from '@/lib/exercise-format';
import type { lessonWorkspace } from '@/server/services/lesson-workspace';
import {
  lessonChoiceAction,
  linkedPracticeAction,
  completeAction,
  practiceAction,
  progressAction,
  submitLessonAnswer,
} from './actions';

type Workspace = NonNullable<Awaited<ReturnType<typeof lessonWorkspace>>>;
type ViewProps = { projectId: string; lessonId: string };

function Origin({ projectId, source }: { projectId: string; source: LessonSource }) {
  return (
    <Link
      className="text-meta text-primary-soft-foreground inline-flex min-h-6 w-fit items-center gap-1.5"
      href={
        source.kind === 'finding'
          ? reviewPath(projectId, source.reviewId) + '#f-' + source.findingId
          : '/projects/' + projectId + '?skill=' + encodeURIComponent(source.skillId)
      }
    >
      <ArrowLeft aria-hidden className="size-4" />
      {source.kind === 'finding' ? '返回复盘原话' : '返回面试准备'}
    </Link>
  );
}

function LessonSourceLink({
  reference,
}: {
  reference: { title: string; url: string; sourceVersion: string };
}) {
  return (
    <a
      className="text-meta text-primary inline-flex w-fit items-center gap-1.5"
      href={reference.url}
      target="_blank"
      rel="noreferrer"
    >
      {reference.title} · {reference.sourceVersion}
      <ExternalLink aria-hidden className="size-4 shrink-0" />
    </a>
  );
}

export function LessonGenerationStatus({
  projectId,
  view,
  waiting,
}: {
  projectId: string;
  view: Extract<Workspace, { kind: 'job' }>;
  /** For a queued generation, what it is waiting for (O1-19). */
  waiting?: React.ReactNode;
}) {
  const failure = lessonFailureCopy[lessonFailureKind(view.error)];
  const retry = (label: string) => (
    <StartLesson projectId={projectId} source={view.source} label={label} />
  );
  const active = view.status === 'queued' || view.status === 'running';
  return (
    <Card className="mx-auto grid w-full max-w-[720px] gap-4">
      <Origin projectId={projectId} source={view.source} />
      <h1 className="text-heading font-semibold">{active ? '正在生成短课' : '生成短课'}</h1>
      {view.preview ? (
        <section
          data-lesson-opening=""
          aria-label="第一节已核验"
          className="border-raised-border bg-muted/40 rounded-item grid min-w-0 gap-3 border p-4"
        >
          <h2 className="text-title font-semibold">{view.preview.title}</h2>
          {view.preview.diagram && <LessonVisual diagram={view.preview.diagram} />}
          <p className="text-body leading-relaxed wrap-anywhere whitespace-pre-line">
            {view.preview.text}
          </p>
          {view.preview.references.map((reference) => (
            <LessonSourceLink key={reference.title + reference.url} reference={reference} />
          ))}
        </section>
      ) : view.brief ? (
        <section
          data-lesson-source=""
          aria-label="先看知识要点"
          className="border-raised-border bg-muted/40 rounded-item grid min-w-0 gap-2 border p-4"
        >
          <h2 className="text-title font-semibold">{view.brief.title}</h2>
          <p className="text-body leading-relaxed wrap-anywhere whitespace-pre-line">
            {view.brief.text}
          </p>
          {view.brief.pitfall && (
            <p className="text-meta text-muted-foreground">易错点　{view.brief.pitfall}</p>
          )}
          <LessonSourceLink reference={view.brief.reference} />
        </section>
      ) : view.warmup ? (
        <section
          data-lesson-warmup=""
          aria-label="课前自查"
          className="border-raised-border bg-muted/40 rounded-item grid min-w-0 gap-3 border p-4"
        >
          <h2 className="text-title font-semibold">课前想一想</h2>
          <p className="text-body leading-relaxed wrap-anywhere whitespace-pre-line">
            {view.warmup.exercise}
          </p>
          <details>
            <summary className="text-primary cursor-pointer">这题看什么</summary>
            <ul className="list-disc space-y-1 pt-2 pl-5">
              {view.warmup.criteria.map((criterion, i) => (
                <li key={i}>{criterion}</li>
              ))}
            </ul>
          </details>
        </section>
      ) : null}
      <LessonGenerationProgress
        generation={view.generation}
        attemptStartedAt={view.attemptStartedAt}
        elapsedMs={view.attemptElapsedMs}
        typical={view.typical}
      />
      {view.status === 'failed' ? (
        <JobProgress
          status="failed"
          step={failure.step}
          errorCode={view.error}
          reason={failure.reason}
          action={retry(failure.action)}
        />
      ) : view.status === 'cancelled' ? (
        <JobProgress status="cancelled" step="短课生成已取消" action={retry('继续生成')} />
      ) : (
        <>
          {view.status === 'queued' && waiting}
          <p className="text-caption text-muted-foreground">
            可以先离开本页，生成会在后台继续。之后可以在
            <Link
              href="/learning"
              className="text-primary-soft-foreground underline underline-offset-2"
            >
              学习空间
            </Link>
            找到这节课。
          </p>
          <RefreshWhilePending
            interactive={
              view.generation.step === 'publishing' || view.generation.step === 'checking_practice'
            }
          />
        </>
      )}
    </Card>
  );
}

function StepExplanation({
  step,
  sourceNumbers,
  previousVisual,
  notes,
}: {
  step: Lesson['steps'][number];
  sourceNumbers: number[];
  previousVisual?: { number: number; diagram: NonNullable<Lesson['steps'][number]['diagram']> };
  notes: ReviewNote[];
}) {
  return (
    <section aria-label="本步讲解" className="grid min-w-0 gap-3">
      {previousVisual && (
        <details className="grid min-w-0">
          <summary className="text-meta text-primary-soft-foreground w-fit cursor-pointer py-1 font-medium">
            回看第 {previousVisual.number} 步图示
          </summary>
          <div className="mt-2 min-w-0">
            <LessonVisual diagram={previousVisual.diagram} />
          </div>
        </details>
      )}
      <p className="text-body leading-relaxed whitespace-pre-line">{step.body}</p>
      <ReviewNotes notes={notes} />
      {sourceNumbers.length > 0 && (
        <div className="text-caption text-muted-foreground flex flex-wrap gap-3">
          {sourceNumbers.map((number) => (
            <a key={number} href={'#source-' + number} className="underline underline-offset-2">
              资料 {number}
            </a>
          ))}
        </div>
      )}
    </section>
  );
}

const unavailableCopy = {
  inactive: '当前项目已停用这份资料，无法用原题自测。',
  missing: '这节旧课没有保存原题，可以另练一道相关题。',
  revealed: '原题附有答案，无法单独用来自测。',
  sensitive: '原题含有敏感信息，已停用自测。',
  context: '原题缺少必要的上下文，暂时不能独立作答。',
};
const variantFailure = {
  unavailable: '暂时没有合适的新条件。',
  not_distinct: '新题和原题太相似，已跳过。',
  ambiguous: '无法确认唯一答案，已跳过这道题。',
  out_of_scope: '新题超出了本课范围。',
  explanation: '解析没有通过核对。',
  answer_conflict: '两次解题的答案不一致。',
  interrupted: '新题尚未核验完成。',
};

export async function LessonContent({
  projectId,
  lessonId,
  selected,
  explain,
  practiceAnswer,
  practiceEnabled,
  linked,
  practiceAvailable = true,
  narrationRate = 1,
  view,
  retake,
}: ViewProps & {
  selected?: string | string[];
  explain: boolean;
  practiceAnswer?: string | string[];
  practiceEnabled: boolean;
  linked?: Awaited<ReturnType<typeof readLessonPractice>>;
  practiceAvailable?: boolean;
  narrationRate?: number;
  view: Extract<Workspace, { kind: 'ready' }>;
  retake?: { reviewId: string; qaItemId: string };
}) {
  const { content, retrieval, source } = view.course;
  const basis = content.teachingBasis;
  const sources = retrieval.hits
    .map((hit, i) => ({ ...hit, number: i + 1 }))
    .filter((hit) => content.sourcePassageIds.includes(hit.passageId));
  const hasPractice = content.practice.length > 0;
  const reviewNotes = content.reviewNotes ?? [];
  const hasQuestions = hasPractice || content.steps.some((item) => item.check);
  const recall = recallTask(view.course, view.practiceUnavailable || linked?.stale);
  const courseTarget = { projectId, lessonId };
  const linkedTarget = { ...courseTarget, digest: linked?.digest ?? practiceDigest(view.course) };
  const switchControl = (
    <PracticeSwitch
      enabled={practiceEnabled}
      local={linked?.intent.source ?? 'unspecified'}
      action={lessonChoiceAction.bind(null, courseTarget)}
    />
  );
  const activeRecall = selected === 'practice' && practiceAnswer === 'self';
  const activeVariant =
    selected === 'practice' && (practiceAnswer === 'variant' || practiceAnswer === 'show-variant');
  const selfHref = '?step=practice&answer=self';
  const lastHref = '?step=' + encodeURIComponent(content.steps.at(-1)!.id);
  if (activeRecall || activeVariant) {
    const attempts = view.attempts.filter(
      (a) => a.itemIndex === (activeRecall ? recallIndex : variantIndex),
    );
    const task = !recall.prompt
      ? undefined
      : activeRecall
        ? { kind: 'short_answer' as const, prompt: recall.prompt, solution: undefined }
        : linked?.item &&
          presentQuestion(
            linked.item,
            canShowSolution(attempts) || practiceAnswer === 'show-variant',
          );
    const mode = activeRecall ? 'recall' : 'variant';
    const checkedStep = content.steps.find((s) => s.check);
    return (
      <article className="mx-auto grid w-full max-w-[720px] min-w-0 gap-4 wrap-anywhere">
        <Link href={lastHref} className="text-primary text-meta flex w-fit items-center gap-1">
          <ArrowLeft aria-hidden className="size-4" />
          回到本课
        </Link>
        <Card className="grid min-w-0 gap-4">
          <header className="grid gap-1">
            <h1 data-lesson-ready="" className="text-title font-semibold">
              {activeRecall ? '原题自测' : '换个条件练'}
            </h1>
            <p className="text-meta text-muted-foreground">
              {activeRecall
                ? '提交后对照原题要求自查，不计入复测。'
                : '根据新条件选出最符合题意的一项。'}
            </p>
          </header>
          {task ? (
            <CoursePractice
              key={lessonId + mode}
              linked={mode}
              itemIndex={0}
              question={task}
              attempts={attempts}
              submit={linkedPracticeAction.bind(null, linkedTarget, mode)}
            />
          ) : (
            <p role="status">
              {recall.reason ? unavailableCopy[recall.reason] : '这道题还未通过核验。'}
            </p>
          )}
          {activeRecall &&
            task &&
            (hasQuestions ? (
              practiceEnabled ? (
                <Button asChild size="sm" variant="secondary" className="justify-self-start">
                  <Link
                    href={
                      hasPractice
                        ? '?step=practice'
                        : '?step=' + encodeURIComponent(checkedStep!.id)
                    }
                  >
                    练课里的选做题
                  </Link>
                </Button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-meta">打开本课练习后可答选做题</p>
                  {switchControl}
                </div>
              )
            ) : linked?.item ? (
              <Button asChild size="sm" variant="secondary" className="justify-self-start">
                <Link href="?step=practice&answer=variant">换个条件练</Link>
              </Button>
            ) : linked?.invalidVariant ? (
              <p role="status" className="text-muted-foreground text-meta">
                已保存的新题未通过校验，仍可自测原题。
              </p>
            ) : linked?.pending ? (
              <p role="status">
                正在核验新题…
                <RefreshWhilePending />
              </p>
            ) : linked?.hasKey ? (
              <>
                {linked.reason && (
                  <p className="text-meta" role="status">
                    {variantFailure[linked.reason]}
                  </p>
                )}
                <PrepareVariant target={linkedTarget} retry={!!linked.reason} />
              </>
            ) : (
              <Link href="/account" className="text-meta text-primary w-fit">
                配置个人 Key 后可另出变式题
              </Link>
            ))}
          {activeVariant && (
            <Link href={selfHref} className="text-meta text-primary w-fit">
              回原题自测
            </Link>
          )}
          <CompleteCourse
            completed={view.completed}
            submit={completeAction.bind(null, courseTarget)}
            next={
              <Link href={lastHref} className="text-primary text-meta">
                回到课程结尾
              </Link>
            }
          />
        </Card>
      </article>
    );
  }
  const chapters = [
    ...content.steps.map(({ id, title }) => ({ id, title })),
    ...((practiceEnabled && hasPractice) || selected === 'practice'
      ? [{ id: 'practice', title: hasPractice ? '课后练习' : '完成本课' }]
      : []),
  ];
  const at = selected === undefined ? 0 : chapters.findIndex((chapter) => chapter.id === selected);
  if (at < 0) notFound();
  const step = content.steps[at];
  const recentVisual = content.steps
    .slice(0, at + 1)
    .reverse()
    .find((s) => s.diagram);
  const diagramStep = recentVisual ?? content.steps.find((s) => s.diagram);
  const answer = step ? view.answers[step.id] : undefined;
  const attempts = step ? (view.stepAttempts[step.id] ?? []) : [];
  const answered = canShowSolution(attempts) || (attempts.length === 0 && answer !== undefined);
  const predicting = Boolean(practiceEnabled && step?.check && !answered && !explain);
  // Flow and sequence diagrams are drawn on the stage so the narration can reveal them (O1-23).
  const shownDiagram = step?.diagram && !predicting ? currentDiagram(step.diagram) : undefined;
  const stageDiagram =
    shownDiagram?.kind === 'flow' || shownDiagram?.kind === 'sequence' ? shownDiagram : undefined;
  const priority =
    !!(retake || recall.prompt) &&
    (practiceEnabled || !linked || linked.intent.source === 'unspecified');
  const completion =
    !step || at === content.steps.length - 1 ? (
      <CompleteCourse
        completed={view.completed}
        submit={completeAction.bind(null, courseTarget)}
        prioritizePractice={priority}
        practice={
          retake ? (
            <form
              action={beginRetake.bind(
                null,
                projectId,
                retake.reviewId,
                retake.qaItemId,
                randomUUID(),
              )}
            >
              <SubmitButton
                variant={priority ? 'primary' : 'secondary'}
                size="sm"
                pendingLabel="正在打开原题…"
              >
                <RotateCcw aria-hidden /> 再答原题
              </SubmitButton>
            </form>
          ) : recall.prompt ? (
            <Button asChild variant={priority ? 'primary' : 'secondary'} size="sm">
              <Link prefetch={false} href={selfHref}>
                {view.attempts.some((a) => a.itemIndex === recallIndex) ? '回看自测' : '自己答一次'}
              </Link>
            </Button>
          ) : (
            practiceEnabled &&
            !hasQuestions && (
              <p role="status" className="text-muted-foreground text-meta">
                {unavailableCopy[recall.reason!]}
              </p>
            )
          )
        }
        next={
          retake ? null : view.practiceUnavailable ? (
            <p className="text-meta text-muted-foreground">
              这份资料当前未在本项目启用，你仍然可以回看短课。
            </p>
          ) : !practiceAvailable ? (
            <Button asChild variant="secondary" size="sm">
              <Link href={'/projects/' + projectId}>查看当前准备路线</Link>
            </Button>
          ) : (
            <>
              <QuickPractice
                projectId={projectId}
                skillId={view.course.skillId}
                primary
                label="练一道相关题"
              />
              <Button asChild variant="secondary" size="sm">
                <Link href={'/projects/' + projectId + '/interviews'}>去模拟面试</Link>
              </Button>
            </>
          )
        }
      />
    ) : null;
  // The stage narrates explanation steps; a question that comes first holds its narration back.
  const stageSteps: StageStep[] = content.steps.map((item) => {
    const itemAttempts = view.stepAttempts[item.id] ?? [];
    const itemAnswered =
      canShowSolution(itemAttempts) ||
      (itemAttempts.length === 0 && view.answers[item.id] !== undefined);
    const questionFirst = Boolean(
      practiceEnabled && item.check && !itemAnswered && !(item.id === step?.id && explain),
    );
    return {
      id: item.id,
      title: item.title,
      // A hidden explanation stays on the server until the learner answers or reveals it.
      narration: questionFirst ? '' : item.narration,
      sentences: questionFirst
        ? []
        : stageSentences(item.narration, item.focus, item.diagram && currentDiagram(item.diagram)),
      questionFirst,
      // Operable visuals, including a generated widget (O1-25), stop autoplay after the step.
      interactive:
        item.diagram?.kind === 'capacity' ||
        item.diagram?.kind === 'event_order' ||
        item.diagram?.kind === 'interleaving' ||
        item.diagram?.kind === 'budget_sim' ||
        item.diagram?.kind === 'pipeline_probe' ||
        Boolean(item.widget),
    };
  });
  const v2 = content.v2;
  const practiceHref = retake
    ? reviewPath(projectId, retake.reviewId)
    : '/projects/' + projectId + '/interviews';
  const finaleBlock =
    v2 && (!step || at === content.steps.length - 1) ? (
      <SpeakBackFinale
        lessonId={lessonId}
        traps={v2.interviewTraps}
        drill={v2.speakBackDrill}
        practiceHref={practiceHref}
        practiceLabel={retake ? '去原题复测' : '去同题实战 / 复测'}
      />
    ) : null;

  let panel;
  if (step) {
    const target = { projectId, lessonId, stepId: step.id };
    panel = (
      <>
        {practiceEnabled && step.check && (
          <StepQuestion
            question={presentQuestion(step.check, !predicting)}
            initial={answer}
            attempts={attempts}
            revealed={explain}
            revealHref={
              predicting
                ? '?step=' + encodeURIComponent(step.id) + '&explain=1#lesson-answer'
                : undefined
            }
            action={submitLessonAnswer.bind(null, target)}
          />
        )}
        {!predicting && (
          <StepExplanation
            step={step}
            previousVisual={
              !step.diagram && recentVisual?.diagram
                ? {
                    number: content.steps.indexOf(recentVisual) + 1,
                    diagram: recentVisual.diagram,
                  }
                : undefined
            }
            notes={reviewNotes.filter((note) => note.stepId === step.id)}
            sourceNumbers={sources
              .filter((s) => step.sourcePassageIds.includes(s.passageId))
              .map((s) => s.number)}
          />
        )}
        {finaleBlock}
        {completion}
      </>
    );
  } else {
    panel = (
      <div id="practice" className="grid gap-3">
        {hasPractice && !practiceEnabled && (
          <p className="text-body">打开本页的「本课练习」，就可以在这里作答。</p>
        )}
        {practiceEnabled &&
          content.practice.map((q, i) => {
            const attempts = view.attempts.filter((a) => a.itemIndex === i);
            const showAnswer = canShowSolution(attempts) || practiceAnswer === String(i + 1);
            return (
              <CoursePractice
                key={i}
                question={presentQuestion(q, showAnswer)}
                itemIndex={i}
                attempts={attempts}
                submit={practiceAction.bind(null, courseTarget)}
              />
            );
          })}
        {finaleBlock}
        {completion}
      </div>
    );
  }
  const lessonHeader = (
    <header className="grid max-w-[720px] gap-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Origin projectId={projectId} source={source} />
        <div className="flex flex-wrap items-center gap-2">
          {v2?.format !== 'drill_card' &&
            practiceEnabled &&
            step &&
            at < content.steps.length - 1 &&
            !hasQuestions &&
            (recall.prompt ? (
              <Button asChild variant="soft" size="sm">
                <Link prefetch={false} href={selfHref}>
                  原题自测
                </Link>
              </Button>
            ) : (
              <span role="status" className="text-meta text-muted-foreground">
                {unavailableCopy[recall.reason!]}
              </span>
            ))}
          {v2?.format !== 'drill_card' && switchControl}
        </div>
      </div>
      <h1 data-lesson-ready="" className="text-title sm:text-heading font-semibold">
        {content.title}
      </h1>
      <details className="group text-meta text-muted-foreground">
        <summary className="flex min-h-7 w-fit cursor-pointer list-none items-center gap-1.5">
          课程来源与目标
          <ChevronDown aria-hidden className="size-4 group-open:rotate-180" />
        </summary>
        <div className="border-border-subtle mt-2 grid gap-3 border-t pt-3">
          <p className="text-caption text-muted-foreground flex items-center gap-1.5">
            <BookOpen aria-hidden className="size-4" />
            {source.kind === 'finding' ? '复盘后的短课' : '面试准备短课'}
            {basis?.format && ' · ' + formatNames[basis.format]}
            {!content.target &&
              source.kind === 'skill' &&
              sources.length === 0 &&
              ' · 根据岗位要点生成'}
          </p>
          {basis?.pitfall && !predicting && <p>{basis.pitfall}</p>}
          {basis?.reference && (
            <a
              href={basis.reference.url}
              target="_blank"
              rel="noreferrer"
              className="text-primary w-fit hover:underline"
            >
              {basis.reference.title} · {basis.reference.sourceVersion}
            </a>
          )}
          {content.selectedTopic && (
            <Link
              className="text-meta text-primary w-fit hover:underline"
              href={
                '/account/materials/' +
                content.selectedTopic.materialId +
                '?item=' +
                content.selectedTopic.itemId +
                '#item-' +
                content.selectedTopic.itemId
              }
            >
              查看我加入这个考点时的原文
            </Link>
          )}
          {!!content.personalReferences?.length && (
            <div className="grid gap-1">
              <p className="text-foreground font-medium">备课时参考的个人考点</p>
              <ul className="grid gap-1.5">
                {content.personalReferences.map((h) => (
                  <li key={h.itemId}>
                    <Link
                      className="text-primary hover:underline"
                      href={
                        '/account/materials/' +
                        h.materialId +
                        '?item=' +
                        h.itemId +
                        '#item-' +
                        h.itemId
                      }
                    >
                      {h.focus}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {source.kind === 'skill' && content.target ? (
            <div className="grid gap-2">
              <p className="text-foreground font-medium">
                {practiceEnabled && hasQuestions ? '对照路线里的原练习' : '查看路线中的学习目标'}
              </p>
              <p className="text-body leading-relaxed whitespace-pre-line">
                {content.target.exercise}
              </p>
              {!predicting && (
                <>
                  <p className="text-foreground font-medium">路线要求</p>
                  <ul className="grid list-disc gap-1 pl-5">
                    {content.target.criteria.map((criterion, i) => (
                      <li key={i}>{criterion}</li>
                    ))}
                  </ul>
                  <p className="text-foreground font-medium">学习目标</p>
                  <ul className="grid list-disc gap-1 pl-5">
                    {content.objectives.map((objective, i) => (
                      <li key={i}>{objective}</li>
                    ))}
                  </ul>
                </>
              )}
              <Link
                href={'/projects/' + projectId + '/lessons/' + lessonId + '/overview'}
                className="text-primary-soft-foreground inline-flex min-h-8 w-fit items-center font-medium"
              >
                对照路线、讲解和选做题
              </Link>
            </div>
          ) : (
            !predicting && (
              <div className="grid gap-1">
                <p className="text-foreground font-medium">学习目标</p>
                <ul className="grid list-disc gap-1 pl-5">
                  {content.objectives.map((o, i) => (
                    <li key={i}>{o}</li>
                  ))}
                </ul>
              </div>
            )
          )}
          {!predicting && <ReviewNotes notes={reviewNotes.filter((note) => !note.stepId)} />}
        </div>
      </details>
    </header>
  );

  if (v2?.format === 'drill_card') {
    return (
      <article className="mx-auto grid w-full max-w-[1180px] min-w-0 gap-4 wrap-anywhere">
        <div className="mx-auto w-full max-w-[780px]">{lessonHeader}</div>
        <DrillCardView
          lessonId={lessonId}
          title={content.title}
          v2={v2}
          visual={diagramStep?.diagram ? <LessonVisual diagram={diagramStep.diagram} /> : undefined}
          summary={content.steps[0]?.body}
          practiceHref={practiceHref}
          practiceLabel={retake ? '去原题复测' : '去同题实战 / 复测'}
          footer={completion}
        />
      </article>
    );
  }

  return (
    <article className="mx-auto grid w-full max-w-[1180px] min-w-0 gap-3 wrap-anywhere sm:gap-4">
      {lessonHeader}
      {v2 && (
        <Card className="grid max-w-[720px] gap-2">
          <div className="flex items-center gap-1.5">
            <Sparkles aria-hidden className="text-primary size-4 shrink-0" />
            <h2 className="text-meta text-primary-soft-foreground font-semibold">
              60 秒面试口述模板
            </h2>
          </div>
          <p className="text-body leading-relaxed whitespace-pre-line">{v2.pitch60s}</p>
        </Card>
      )}
      <LessonReader
        chapters={chapters}
        at={at}
        steps={stageSteps}
        target={courseTarget}
        rate={narrationRate}
        practiceEnabled={practiceEnabled}
        stageDiagram={stageDiagram}
        stageWidget={step?.widget && !predicting ? step.widget : undefined}
        recordProgress={progressAction.bind(null, courseTarget)}
        visual={
          step?.diagram && !predicting && !stageDiagram ? (
            <LessonVisual diagram={step.diagram} />
          ) : undefined
        }
        panel={panel}
        chat={
          <ClassroomChat
            key={lessonId}
            target={courseTarget}
            stepId={chapters[at]!.id}
            initial={view.chat}
            hintFor={predicting ? step?.check?.prompt : undefined}
            sources={sources.map(({ passageId, number }) => ({ passageId, number }))}
          />
        }
        diagramStepId={diagramStep?.id}
        sources={
          sources.length > 0 && (
            <Card className="grid gap-3">
              <details className="group">
                <summary className="text-title flex w-fit cursor-pointer list-none items-center gap-2 font-semibold">
                  参考资料（{sources.length} 段）
                  <ChevronDown aria-hidden className="size-4 group-open:rotate-180" />
                </summary>
                <div className="mt-3 grid gap-3">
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
                </div>
              </details>
            </Card>
          )
        }
      />
    </article>
  );
}
