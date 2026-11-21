import { CornerDownLeft, MessageSquareText, MessagesSquare, TextQuote } from 'lucide-react';
import type { ReportFinding, ReportQuestion, ReportSpeech } from '@/lib/review-detail';
import type { AnswerEvidence } from '@/lib/review-status';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { EvidenceHighlight } from './evidence-highlight';

export function MarkedAnswer({
  text,
  span,
  neutral = false,
}: {
  text: string;
  span?: AnswerEvidence;
  neutral?: boolean;
}) {
  if (!span || text.slice(span.charStart, span.charEnd) !== span.quote) return <>{text}</>;
  return (
    <>
      {text.slice(0, span.charStart)}
      <EvidenceHighlight
        id="review-quote"
        tabIndex={-1}
        active
        verdict={neutral ? 'insufficient_evidence' : 'keep'}
        className="scroll-m-8"
      >
        {span.quote}
      </EvidenceHighlight>
      {text.slice(span.charEnd)}
    </>
  );
}
export function TranscriptView({
  question,
  speech,
  finding,
  span,
}: {
  question: ReportQuestion;
  speech: ReportSpeech[];
  finding?: ReportFinding;
  span?: AnswerEvidence;
}) {
  const ids = [...question.questionIds, ...question.answerIds];
  const extra = span && !ids.includes(span.utteranceId) ? span.utteranceId : null;
  const rows = speech.filter((s) => ids.includes(s.id) || s.id === extra);
  return (
    <Card aria-labelledby="transcript-title" className="grid min-w-0 content-start gap-4">
      <header className="flex items-center justify-between gap-2">
        <h3 id="transcript-title" className="text-title flex items-center gap-2 font-semibold">
          <MessagesSquare aria-hidden className="text-muted-foreground size-5" />
          问答原文
        </h3>
        {span && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => document.getElementById('feedback-' + finding?.id)?.focus()}
          >
            <CornerDownLeft aria-hidden />
            返回评价
          </Button>
        )}
      </header>
      <div className="grid gap-3">
        {rows.map((u) => {
          const candidate = u.role === 'candidate';
          const active = span?.utteranceId === u.id;
          return (
            <div
              key={u.id}
              className={cn(
                'rounded-item grid gap-2 p-4',
                candidate ? 'bg-primary-soft/45' : 'bg-muted',
              )}
            >
              <h4
                className={cn(
                  'text-caption flex items-center gap-1.5 font-semibold',
                  candidate ? 'text-primary-soft-foreground' : 'text-muted-foreground',
                )}
              >
                {candidate ? (
                  <TextQuote aria-hidden className="size-4" />
                ) : (
                  <MessageSquareText aria-hidden className="size-4" />
                )}
                {u.id === extra
                  ? '此前的回答'
                  : candidate
                    ? '你的回答'
                    : u.role === 'interviewer'
                      ? '面试官'
                      : '身份待确认'}
                {active && <span className="text-muted-foreground font-normal">· 已定位原话</span>}
              </h4>
              <p
                className={cn(
                  'text-body leading-loose wrap-anywhere whitespace-pre-wrap',
                  !candidate && 'text-muted-foreground',
                )}
              >
                <MarkedAnswer
                  text={u.text}
                  span={active ? span : undefined}
                  neutral={finding?.issueType === 'insufficient_context'}
                />
              </p>
              {u.audioId && (
                <audio
                  controls
                  preload="none"
                  aria-label="回放这次回答"
                  className="w-full"
                  src={'/api/media/' + u.audioId}
                />
              )}
            </div>
          );
        })}
        {!question.answered && (
          <p className="text-meta text-muted-foreground px-1">本题没有已确认的回答。</p>
        )}
      </div>
    </Card>
  );
}
