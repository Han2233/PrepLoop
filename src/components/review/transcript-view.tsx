import { InterviewMaterial } from '../interviews/interview-material';
import { CornerDownLeft, MessageSquareText, MessagesSquare, TextQuote } from 'lucide-react';
import {
  feedbackGroup,
  type ReportFinding,
  type ReportQuestion,
  type ReportSpeech,
} from '@/lib/review-detail';
import type { AnswerEvidence } from '@/lib/review-status';
import { rangeLabel, type SpeechRange } from '@/lib/review-audio';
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
  current = [],
  onSeek,
}: {
  current?: ReportSpeech[];
  onSeek?: (range: SpeechRange) => void;
  question: ReportQuestion;
  speech: ReportSpeech[];
  finding?: ReportFinding;
  span?: AnswerEvidence;
}) {
  const ids = [...question.questionIds, ...question.answerIds];
  const extra = span && !ids.includes(span.utteranceId) ? span.utteranceId : null;
  const rows = speech.filter((s) => ids.includes(s.id) || s.id === extra);
  return (
    <Card
      aria-labelledby="transcript-title"
      className="grid min-w-0 content-start gap-4 lg:sticky lg:top-4 lg:flex lg:max-h-[calc(100dvh-2rem)] lg:flex-col"
    >
      <header className="flex shrink-0 items-center justify-between gap-2">
        <h2 id="transcript-title" className="text-title flex items-center gap-2 font-semibold">
          <MessagesSquare aria-hidden className="text-primary-soft-foreground size-5" />
          问答原文
        </h2>
        {span && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => document.getElementById('feedback-' + finding?.id)?.focus()}
          >
            <CornerDownLeft aria-hidden />
            返回反馈
          </Button>
        )}
      </header>
      <div
        id="review-transcript"
        className="grid gap-3 lg:-m-1 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:p-1"
      >
        {question.material && <InterviewMaterial text={question.material} />}
        {rows.map((u) => {
          const candidate = u.role === 'candidate';
          const atPlayhead = current.some((row) => row.id === u.id);
          const range = u.range;
          const active = span?.utteranceId === u.id;
          return (
            <div
              key={u.id}
              aria-current={atPlayhead ? 'time' : undefined}
              className={cn(
                'rounded-item relative grid gap-2 p-4',
                candidate ? 'bg-primary-soft/45' : 'bg-muted',
                atPlayhead && 'ring-primary ring-2',
              )}
            >
              <h3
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
                {atPlayhead && (
                  <span className="text-muted-foreground font-normal">
                    · {range?.precision === 'chunk' ? '当前分块' : '当前位置'}
                  </span>
                )}
                {active && <span className="text-muted-foreground font-normal">· 已定位原话</span>}
              </h3>
              {onSeek &&
                (range ? (
                  <button
                    type="button"
                    onClick={() => onSeek(range)}
                    aria-label={'定位到' + rangeLabel(range) + '，' + u.text}
                    className="text-caption text-primary-soft-foreground min-h-6 w-fit cursor-pointer rounded-full text-left tabular-nums after:absolute after:inset-0"
                  >
                    {rangeLabel(range)}
                  </button>
                ) : (
                  <span className="text-caption text-muted-foreground">无时间信息</span>
                ))}
              <p
                className={cn(
                  'text-body leading-loose wrap-anywhere whitespace-pre-wrap',
                  !candidate && 'text-muted-foreground',
                )}
              >
                <MarkedAnswer
                  text={u.text}
                  span={active ? span : undefined}
                  neutral={!!finding && feedbackGroup(finding) === 'clarify'}
                />
              </p>
              {u.audioId && (
                <audio
                  id={'clip-' + u.id}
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
