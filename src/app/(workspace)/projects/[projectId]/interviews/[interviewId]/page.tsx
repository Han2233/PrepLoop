import { readReviewPreview } from '@/server/services/reviews';
import { ReviewPreview } from '@/components/review/review-preview';
import { InterviewMaterial } from '@/components/interviews/interview-material';
import { ClosingQuestion } from '@/components/interviews/closing-question';
import { finishInterviewClosing } from '@/app/(workspace)/interviews/closing-action';
import { interviewClosingView } from '@/server/services/interview-closing';
import { acknowledgeInterviewQuestion } from '@/app/(workspace)/interviews/presentation-action';
import { InterviewTime } from '@/components/interviews/interview-time';
import { PageHeader } from '@/components/common/page-header';
import { comparisonPath } from '@/lib/answer-comparison';
import { reportComparisons } from '@/server/services/retakes';
import { Check } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  answer,
  end,
  retry,
  retryInterviewReview,
  showPracticeHint,
  skipQuestion,
  stopAdvance,
} from '@/app/(workspace)/interviews/actions';
import { JobProgress } from '@/components/common/job-progress';
import { QueueNote } from '@/app/(workspace)/queue-note';
import { updateNarrationSettings } from '@/app/(workspace)/account/actions';
import { personalKeyErrorMessage } from '@/lib/deepseek-key';
import { RefreshWhilePending } from '@/components/common/refresh-while-pending';
import { SubmitButton } from '@/components/common/submit-button';
import { getNarrationSettings } from '@/server/services/account';
import { QuickPractice } from '@/components/interviews/quick-practice';
import { SpokenQuestion } from '@/components/interviews/spoken-question';
import { InterviewStage } from '@/components/interviews/interview-stage';
import { EndControl } from '@/components/interviews/answer-form';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { interviewIds, questionLabel } from '@/lib/interviews';
import { sessionLabel } from '@/lib/interview-session';
import { reviewPath } from '@/lib/review-detail';
import { requireOwner } from '@/server/next/auth';
import { interviewView } from '@/server/services/interviews';
import { routeRefreshStatus } from '@/server/services/project-refresh';

export default async function InterviewPage({
  params,
}: PageProps<'/projects/[projectId]/interviews/[interviewId]'>) {
  const ctx = await requireOwner();
  const parsed = interviewIds.safeParse(await params);
  if (!parsed.success) notFound();
  const { projectId, interviewId: id } = parsed.data;
  const view = await interviewView(ctx, projectId, id);
  if (!view) notFound();
  const { ended, turns } = view;
  const preview =
    ended && !view.reviewId && view.reviewJob ? await readReviewPreview(ctx, projectId, id) : null;
  const closing = ended && view.session ? await interviewClosingView(ctx, projectId, id) : null;
  const refresh = ended && view.assistedPractice ? await routeRefreshStatus(ctx, projectId) : null;
  const current = turns.at(-1);
  const count = turns.filter((t) => t.answer !== null).length;
  // This question's exchange so far, without numbers: earlier turns of the same main question.
  const thread = current ? turns.filter((t) => t.mainIndex === current.mainIndex) : [];
  const material = current?.material ?? thread[0]?.material;
  const exchanges = (list: typeof turns) =>
    list.map((t) => ({ question: t.question, answer: t.answer }));
  const [comparison] =
    view.retake && view.reviewId ? await reportComparisons(ctx, projectId, view.reviewId) : [];
  const reviewFailed =
    view.reviewJob?.status === 'failed' || view.reviewJob?.status === 'cancelled';
  return (
    <div
      className={
        material && !ended
          ? 'mx-auto grid w-full max-w-5xl gap-4'
          : 'mx-auto grid w-full max-w-[720px] gap-4'
      }
    >
      <PageHeader
        eyebrow={
          view.materialInterview && !view.retake
            ? ended
              ? '面经模拟'
              : '面经模拟 · ' +
                ((view.turns.at(-1)?.mainIndex ?? 0) + 1) +
                ' / ' +
                view.materialQuestionCount
            : view.session && sessionLabel(view.session)
        }
        meta={
          !ended &&
          view.remainingMs !== undefined &&
          view.asOfMs !== undefined && (
            <InterviewTime
              key={view.presentedAt ?? view.status}
              remainingMs={view.remainingMs}
              presentedAt={view.presentedAt}
              asOfMs={view.asOfMs}
              acknowledge={
                current && view.presentationPending
                  ? acknowledgeInterviewQuestion.bind(null, projectId, id, current.seq)
                  : undefined
              }
            />
          )
        }
        title={
          view.retake
            ? ended
              ? '原题复测已结束'
              : '重新回答'
            : view.guidedPractice
              ? ended
                ? '单题练习已结束'
                : '单题练习'
              : ended
                ? '面试已结束'
                : '模拟面试'
        }
      />
      {view.advanceReview && (
        <form action={stopAdvance.bind(null, projectId, id)}>
          <SubmitButton size="sm" variant="secondary" pendingLabel="正在停止…">
            停止提前核对并清除临时结果
          </SubmitButton>
        </form>
      )}
      {ended ? (
        <>
          <Card className="grid gap-2">
            <h2 className="text-title flex items-center gap-2 font-semibold">
              <Check aria-hidden className="text-primary size-5" />
              已提交 {count} 个回答
            </h2>
            <p className="text-body text-muted-foreground">
              {view.assistedPractice
                ? '已看提示 · 回答已保存到练习记录。'
                : view.reviewId
                  ? '复盘已完成。'
                  : reviewFailed
                    ? (personalKeyErrorMessage(view.reviewJob?.lastError) ??
                      '复盘生成失败，你的回答已保存。')
                    : count
                      ? view.reviewJob?.status === 'running'
                        ? '回答已保存 · 正在复盘，可以离开。'
                        : '回答已保存 · 复盘排队中，可以离开。'
                      : '本场未作答。你可以回到项目重新开始。'}
            </p>
            {view.remainingTopicsCount > 0 && (
              <p className="text-meta text-muted-foreground">
                还有 {view.remainingTopicsCount} 道主问题没问到，可以留到下一场。
              </p>
            )}
            {view.assistedPractice &&
              (refresh ? (
                <Button asChild variant="soft" className="justify-self-start">
                  <Link href={'/projects/' + projectId}>查看路线更新</Link>
                </Button>
              ) : (
                <QuickPractice projectId={projectId} label="再独立练一题" primary />
              ))}
            {comparison && (
              <Button asChild className="justify-self-start">
                <Link href={comparisonPath(projectId, comparison.qaItemId, comparison.reviewId)}>
                  查看回答对比
                </Link>
              </Button>
            )}
            {!view.reviewId && view.reviewJob?.status === 'queued' && (
              <QueueNote jobId={view.reviewJob.id} />
            )}
            {!view.reviewId &&
              (view.reviewJob?.status === 'queued' || view.reviewJob?.status === 'running') && (
                <RefreshWhilePending />
              )}
            {reviewFailed && (
              <form action={retryInterviewReview.bind(null, projectId, id)}>
                <SubmitButton size="sm" pendingLabel="正在重试…">
                  重新生成复盘
                </SubmitButton>
              </form>
            )}
            {view.reviewId && (
              <Button
                asChild
                variant={comparison ? 'secondary' : 'primary'}
                className="mt-1 justify-self-start"
              >
                <Link href={reviewPath(projectId, view.reviewId)}>
                  {view.retake ? '查看本次复测复盘' : '查看面试复盘'}
                </Link>
              </Button>
            )}
          </Card>
          {closing && (
            <ClosingQuestion
              exchange={closing.exchange}
              save={finishInterviewClosing.bind(null, projectId, id)}
            />
          )}
          <ReviewPreview preview={preview} />
          {turns.length > 0 && (
            <Card>
              <h2 className="text-title mb-2 font-semibold">本场问答</h2>
              <ol className="divide-border-subtle divide-y">
                {turns.map((t) => (
                  <li key={t.seq} className="grid gap-2 py-4 last:pb-0">
                    <p className="text-caption text-muted-foreground">
                      {questionLabel(t.mainIndex, t.followUpIndex)}
                    </p>
                    {t.material && <InterviewMaterial text={t.material} />}
                    <h3 className="text-body font-semibold wrap-anywhere">{t.question}</h3>
                    <p className="text-body text-muted-foreground wrap-anywhere whitespace-pre-wrap">
                      {t.answer ?? (t.skipped ? '未作答 · 已跳过' : '未作答')}
                    </p>
                    {t.hintLevel && <p className="text-meta text-muted-foreground">看过提示</p>}
                    {t.answerAudioId && (
                      <audio
                        controls
                        preload="none"
                        className="w-full"
                        aria-label="回放这次回答"
                        src={'/api/media/' + t.answerAudioId}
                      />
                    )}
                  </li>
                ))}
              </ol>
            </Card>
          )}
          <div>
            <Button asChild variant="secondary">
              <Link href={'/projects/' + projectId}>返回项目</Link>
            </Button>
          </div>
        </>
      ) : (
        <>
          {view.status === 'awaiting_answer' && current ? (
            <SpokenQuestion
              key={current.seq}
              target={{ projectId, interviewId: id, seq: current.seq }}
              question={current.question}
              material={material}
              archetype={view.archetype}
              earlier={exchanges(thread.filter((t) => t.seq < current.seq))}
              settings={await getNarrationSettings(ctx)}
              settingsAction={updateNarrationSettings}
              end={end.bind(null, projectId, id)}
              hasAnswers={count > 0}
              skip={
                !view.retake && !view.guidedPractice
                  ? skipQuestion.bind(null, projectId, id, current.seq)
                  : undefined
              }
              hint={
                view.guidedPractice
                  ? showPracticeHint.bind(null, projectId, id, current.seq)
                  : undefined
              }
              hintLevel={current.hintLevel}
              guide={view.practiceGuide}
              answer={answer.bind(null, projectId, id, current.seq)}
              context={
                view.retake?.context.length ? (
                  <details className="text-meta text-muted-foreground">
                    <summary className="cursor-pointer">查看原追问的上文</summary>
                    <div className="mt-2 grid gap-2">
                      {view.retake.context.map((c, i) => (
                        <p key={i}>
                          <strong>{c.speakerRole === 'interviewer' ? '面试官' : '候选人'}</strong>　
                          {c.text}
                        </p>
                      ))}
                    </div>
                  </details>
                ) : undefined
              }
            />
          ) : (
            <>
              <div
                className={
                  material
                    ? 'grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]'
                    : undefined
                }
              >
                {material && <InterviewMaterial text={material} />}
                <InterviewStage
                  earlier={exchanges(thread)}
                  phase={view.failed ? 'none' : 'loading'}
                  status={
                    view.failed
                      ? '暂时没能继续'
                      : current?.answer
                        ? '回答已保存 · 面试官正在准备下一题'
                        : current?.skipped
                          ? '已跳过 · 面试官正在准备下一题'
                          : '面试官正在准备问题'
                  }
                />
              </div>
              {view.failed ? (
                <Card aria-live="polite">
                  <JobProgress
                    status="failed"
                    step="准备问题"
                    errorCode={view.jobError}
                    reason={count ? '回答已保存，可以重试或结束面试。' : '可以重新生成这道题。'}
                    action={
                      <form action={retry.bind(null, projectId, id, view.version)}>
                        <SubmitButton size="sm" pendingLabel="正在重试…">
                          重新生成
                        </SubmitButton>
                      </form>
                    }
                  />
                </Card>
              ) : (
                <>
                  {view.jobStatus === 'queued' && <QueueNote jobId={view.jobId} />}
                  <RefreshWhilePending interactive />
                </>
              )}
              <footer className="flex flex-wrap items-start justify-between gap-3">
                <Button asChild variant="secondary" size="sm">
                  <Link href={'/projects/' + projectId}>稍后继续</Link>
                </Button>
                <EndControl hasAnswers={count > 0} action={end.bind(null, projectId, id)} />
              </footer>
            </>
          )}
        </>
      )}
    </div>
  );
}
