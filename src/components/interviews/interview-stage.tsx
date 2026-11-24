import { Fragment, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { AudioBars, StageAvatar } from '../common/stage-avatar';

/** One earlier exchange of the current question: what was asked and what the learner said. */
export type StageExchange = { question: string; answer: string | null };

const bubble = 'rounded-item text-body max-w-[92%] px-4 py-3 leading-relaxed wrap-anywhere';

/**
 * The mock interview stage (O1-24): the interviewer and their speaking state, then this
 * question's exchange so far as a dialogue. It shows no question number, total or follow-up
 * count while the learner answers, and never an evaluation during the interview.
 */
export function InterviewStage({
  earlier,
  question,
  phase,
  status,
  controls,
}: {
  earlier: StageExchange[];
  /** The question waiting for an answer; absent while the interviewer prepares the next one. */
  question?: string;
  phase: 'none' | 'loading' | 'speaking' | 'silent';
  status: string;
  controls?: ReactNode;
}) {
  return (
    <section
      aria-label="面试舞台"
      className="bg-stage-gradient text-stage-foreground rounded-card shadow-card grid min-w-0 gap-4 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center gap-3">
        <StageAvatar label="面" speaking={phase === 'speaking'} />
        <div className="grid min-w-0 flex-1 gap-0.5">
          <p className="text-meta font-semibold">面试官</p>
          <p role="status" className="text-caption text-stage-muted flex items-center gap-2">
            <AudioBars phase={phase} />
            {status}
          </p>
        </div>
        {controls && <div className="flex flex-wrap items-center gap-1.5">{controls}</div>}
      </div>
      {(earlier.length > 0 || question) && (
        <ol aria-label="本题对话" className="grid gap-3">
          {earlier.map((exchange, i) => (
            <Fragment key={i}>
              <li
                className={cn(
                  bubble,
                  'bg-stage-surface text-stage-foreground border-stage-border justify-self-start rounded-tl-sm border',
                )}
              >
                <span className="sr-only">面试官：</span>
                {exchange.question}
              </li>
              <li
                className={cn(
                  bubble,
                  'bg-primary-soft text-primary-soft-foreground justify-self-end rounded-tr-sm whitespace-pre-wrap',
                )}
              >
                <span className="sr-only">你的回答：</span>
                {exchange.answer ?? '未作答'}
              </li>
            </Fragment>
          ))}
          {question && (
            <li
              aria-current="true"
              className={cn(
                bubble,
                'bg-card text-foreground border-stage-border text-title justify-self-start rounded-tl-sm border font-semibold',
                phase === 'speaking' && 'ring-live ring-2',
              )}
            >
              <span className="sr-only">面试官：</span>
              {question}
            </li>
          )}
        </ol>
      )}
    </section>
  );
}
