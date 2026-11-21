import { MessageCircle, Check } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { answer, end, retry } from '@/app/(workspace)/interviews/actions';
import { JobProgress } from '@/components/common/job-progress';
import { RefreshWhilePending } from '@/components/common/refresh-while-pending';
import { SubmitButton } from '@/components/common/submit-button';
import { AnswerForm, EndControl } from '@/components/interviews/answer-form';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { interviewIds, questionLabel } from '@/lib/interviews';
import { reviewPath } from '@/lib/review-detail';
import { requireOwner } from '@/server/next/auth';
import { interviewView } from '@/server/services/interviews';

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
  const current = turns.at(-1);
  const count = turns.filter((t) => t.answer !== null).length;
  return (
    <div className="mx-auto grid w-full max-w-[720px] gap-4">
      <header className="grid gap-1">
        <p className="text-meta text-muted-foreground">{view.projectTitle}</p>
        <h1 className="text-heading font-semibold">{ended ? '面试已结束' : '模拟面试'}</h1>
      </header>
      {ended ? (
        <>
          <Card className="grid gap-2">
            <h2 className="text-title flex items-center gap-2 font-semibold">
              <Check aria-hidden className="text-primary size-5" />
              已提交 {count} 个回答
            </h2>
            <p className="text-body text-muted-foreground">
              {view.reviewId
                ? '复盘已完成，可以逐题查看反馈和回答原话。'
                : count
                  ? '问答记录已保存，已加入复盘队列。'
                  : '本场未作答。你可以回到项目重新开始。'}
            </p>
            {view.reviewId && (
              <Button asChild className="mt-1 justify-self-start">
                <Link href={reviewPath(projectId, view.reviewId)}>查看面试复盘</Link>
              </Button>
            )}
          </Card>
          {turns.length > 0 && (
            <Card>
              <h2 className="text-title mb-2 font-semibold">本场问答</h2>
              <ol className="divide-border-subtle divide-y">
                {turns.map((t) => (
                  <li key={t.seq} className="grid gap-2 py-4 last:pb-0">
                    <p className="text-caption text-muted-foreground">
                      {questionLabel(t.mainIndex, t.followUpIndex)}
                    </p>
                    <h3 className="text-body font-semibold wrap-anywhere">{t.question}</h3>
                    <p className="text-body text-muted-foreground wrap-anywhere whitespace-pre-wrap">
                      {t.answer ?? '未作答'}
                    </p>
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
            <Card className="grid gap-5">
              <div className="text-meta text-muted-foreground flex items-center gap-2">
                <MessageCircle aria-hidden className="text-primary size-4" />
                面试官
              </div>
              <h2 className="text-title leading-relaxed font-semibold wrap-anywhere">
                {current.question}
              </h2>
              <div className="border-border-subtle border-t pt-4">
                <AnswerForm
                  target={{ projectId, interviewId: id, seq: current.seq }}
                  key={current.seq}
                  action={answer.bind(null, projectId, id, current.seq)}
                  draftKey={'preploop:answer:' + id + ':' + current.seq}
                />
              </div>
            </Card>
          ) : (
            <Card aria-live="polite">
              {view.failed ? (
                <JobProgress
                  status="failed"
                  step="准备下一题"
                  reason="生成问题时遇到了问题，已提交的回答已保存。"
                  action={
                    <form action={retry.bind(null, projectId, id, view.version)}>
                      <SubmitButton size="sm" pendingLabel="正在重试…">
                        重新生成
                      </SubmitButton>
                    </form>
                  }
                />
              ) : (
                <>
                  <JobProgress
                    status={view.jobStatus === 'running' ? 'running' : 'queued'}
                    step={count ? '回答已保存，面试官正在准备下一题' : '面试官正在准备问题'}
                  />
                  <RefreshWhilePending />
                </>
              )}
            </Card>
          )}
          <footer className="flex flex-wrap items-start justify-between gap-3">
            <Button asChild variant="secondary" size="sm">
              <Link href={'/projects/' + projectId}>稍后继续</Link>
            </Button>
            <EndControl hasAnswers={count > 0} action={end.bind(null, projectId, id)} />
          </footer>
        </>
      )}
    </div>
  );
}
