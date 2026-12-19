'use client';

import { ChevronDown, CircleCheck, CornerUpLeft, MessageSquareText } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { supplementLabels } from '@/lib/fact-supplement';
import {
  reviewPath,
  questionName,
  type ReportQuestion,
  type ActionRanking,
  type ReportSpeech,
  type ReviewActionItem,
} from '@/lib/review-detail';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { evidenceAudioLabel, questionRange, speechAt, type SpeechRange } from '@/lib/review-audio';
import { AudioTimeline } from './audio-timeline';
import { ReportOverview } from './report-overview';
import { StartLesson } from '../lessons/start-lesson';
import { FindingCard } from './finding-card';
import { QuestionNav } from './question-nav';
import { TranscriptView } from './transcript-view';

function subscribe(notify: () => void) {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
}
const hash = () => window.location.hash;
const initialHash = () => '';
function locateMark() {
  const mark = document.getElementById('review-quote');
  mark?.focus({ preventScroll: true });
  mark?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
}
/** Brings a feedback card into view and keeps its quote visible in the transcript's own scroll. */
function revealCard(findingId: string) {
  const card = document.getElementById('feedback-' + findingId);
  card?.focus({ preventScroll: true });
  card?.scrollIntoView({ block: 'start', behavior: 'instant' });
  const box = document.getElementById('review-transcript');
  const mark = document.getElementById('review-quote');
  // On narrow screens the transcript does not scroll by itself; leave the page on the card.
  if (!box || !mark || box.scrollHeight <= box.clientHeight) return;
  const outer = box.getBoundingClientRect(),
    inner = mark.getBoundingClientRect();
  if (inner.top < outer.top || inner.bottom > outer.bottom)
    box.scrollTop += inner.top - outer.top - 16;
}

export function ReportReader({
  projectId,
  reviewId,
  questions,
  speech,
  supplementControls,
  retakeControls,
  comparisonControls,
  actions = [],
  ranking,
  recordingId,
}: {
  projectId: string;
  reviewId: string;
  questions: ReportQuestion[];
  speech: ReportSpeech[];
  supplementControls?: Record<string, React.ReactNode>;
  /** The retake form of each answered question, shown on its re-answer feedback or below. */
  retakeControls?: Record<string, React.ReactNode>;
  comparisonControls?: Record<string, React.ReactNode>;
  /** Follow-up actions merged per skill for study, in the planner's order (O1-17). */
  actions?: ReviewActionItem[];
  ranking?: ActionRanking;
  recordingId?: string | null;
}) {
  const location = useSyncExternalStore(subscribe, hash, initialHash);
  const [fragment, number] = location.slice(1).split('/');
  const anchor =
    questions.find(
      (q) =>
        fragment === 'q-' + q.id ||
        q.findings.some((f) => fragment === 'f-' + f.id || fragment === 's-' + f.id),
    ) ??
    questions.find((q) => q.answered) ??
    questions[0];
  const anchoredFinding = anchor?.findings.find((f) => fragment === 'f-' + f.id);
  const index = Number(number ?? 0);
  const evidence = anchoredFinding?.evidence[index] ?? anchoredFinding?.evidence[0];
  const byId = useMemo(() => new Map(speech.map((u) => [u.id, u])), [speech]);
  const owners = useMemo(
    () =>
      new Map(
        questions.flatMap((q) => [...q.questionIds, ...q.answerIds].map((id) => [id, q] as const)),
      ),
    [questions],
  );
  const [followed, setFollowed] = useState<{ location: string; id: string } | null>(null);
  const [position, setPosition] = useState<number | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const pendingSeek = useRef<SpeechRange | null>(null);
  // Set when the overview opens a finding: show its card instead of jumping to the transcript.
  const revealing = useRef(false);
  const question =
    (followed?.location === location && questions.find((q) => q.id === followed.id)) || anchor;
  const finding = question === anchor ? anchoredFinding : undefined;
  const span = finding ? evidence : undefined;
  const current = speechAt(speech, position);

  const seek = useCallback((range?: SpeechRange | null) => {
    const audio = audioRef.current;
    if (!audio) return;
    pendingSeek.current = range ?? null;
    if (!range) {
      audio.pause();
      return;
    }
    if (audio.readyState === 0) return;
    pendingSeek.current = null;
    if (Number.isFinite(audio.duration) && range.startMs >= audio.duration * 1000) {
      audio.pause();
      return;
    }
    audio.currentTime = range.startMs / 1000;
  }, []);
  const target = anchoredFinding
    ? evidence && byId.get(evidence.utteranceId)?.range
    : anchor && questionRange(anchor, byId);
  const locateAnchor = useCallback(() => {
    if (fragment?.startsWith('s-') && number) {
      const note = document.getElementById('supplement-' + number);
      note?.focus({ preventScroll: true });
      note?.scrollIntoView({ block: 'start' });
      return;
    }
    if (anchoredFinding && revealing.current) {
      revealing.current = false;
      revealCard(anchoredFinding.id);
    } else if (anchoredFinding) {
      if (evidence) {
        locateMark();
        const clip = document.getElementById(
          'clip-' + evidence.utteranceId,
        ) as HTMLAudioElement | null;
        if (clip) clip.currentTime = 0;
      } else document.getElementById('feedback-' + anchoredFinding.id)?.focus();
    }
    if (fragment && (anchoredFinding || fragment === 'q-' + anchor?.id)) seek(target);
  }, [anchor, anchoredFinding, evidence, fragment, number, seek, target]);
  // Refreshing while an analysis or ranking is pending hands in new props every few seconds; only
  // a new address moves the page, so the reader stays on the question and position they chose.
  const located = useRef<string | null>(null);
  useEffect(() => {
    if (located.current === location) return;
    located.current = location;
    locateAnchor();
  }, [location, locateAnchor]);

  function onClock(audio: HTMLAudioElement, navigate: boolean) {
    const ms = Math.round(audio.currentTime * 1000);
    setPosition(ms);
    if (!navigate || hash() !== location) return;
    const active = speechAt(speech, ms);
    if (!active.length) return;
    // Shared chunk boundaries can cover two questions. Keep the reader's current context.
    const includesQuestion = (q: ReportQuestion | undefined) =>
      active.some(
        (u) => owners.get(u.id) === q || (q === anchor && u.id === evidence?.utteranceId),
      );
    if (question && includesQuestion(question)) return;
    const next = active.map((u) => owners.get(u.id)).find((q) => q !== undefined);
    if (next) setFollowed({ location, id: next.id });
  }
  if (!question) return <Card>这份报告还没有问答记录。</Card>;
  function select(fragment: string) {
    setFollowed(null);
    if (window.location.hash === '#' + fragment) {
      // A playback transition may have hidden the selected quote until the next render.
      requestAnimationFrame(locateAnchor);
    } else window.location.hash = fragment;
  }
  function openFinding(id: string) {
    revealing.current = true;
    select('f-' + id);
  }
  const itemOf = new Map(actions.flatMap((item) => item.findingIds.map((id) => [id, item])));
  const leadName = (findingId: string) => {
    const owner = questions.find((q) => q.findings.some((f) => f.id === findingId));
    return owner ? questionName(owner) : '另一题';
  };
  const visible = question.findings.filter((f) => f.verdict !== 'withdraw');
  const withdrawn = question.findings.filter((f) => f.verdict === 'withdraw');
  const retakeOnCard = visible.some((f) => f.action?.type === 're_answer');
  const retake = retakeControls?.[question.id];
  const comparisons = comparisonControls?.[question.id];
  const lead = actions.flatMap((item) => {
    if (item.state !== 'pending') return [];
    const id = item.findingIds[0];
    const owner = questions.find((q) => q.answered && q.findings.some((f) => f.id === id));
    const entry = owner?.findings.find((f) => f.id === id);
    const quote = entry?.evidence.find((part) => {
      const utterance = byId.get(part.utteranceId);
      return (
        owner?.answerIds.includes(part.utteranceId) &&
        utterance?.role === 'candidate' &&
        part.quote.trim() &&
        utterance.text.includes(part.quote)
      );
    });
    if (
      !owner ||
      !entry ||
      !quote ||
      !entry.issueType ||
      !entry.action ||
      (entry.verdict !== 'keep' && entry.verdict !== 'revise') ||
      entry.action.type !== item.activity
    )
      return [];
    return [{ owner, entry, quote }];
  })[0];
  const leadAction = !lead ? null : lead.entry.action?.type === 'learn' ? (
    <StartLesson
      primary
      projectId={projectId}
      source={{ kind: 'finding', reviewId, findingId: lead.entry.id }}
    />
  ) : lead.entry.action?.type === 're_answer' ? (
    retakeControls?.[lead.owner.id]
  ) : null;
  const finishUrl = '/projects/' + projectId + '?finishedReview=' + encodeURIComponent(reviewId);
  return (
    <>
      <ReportOverview
        questions={questions}
        actions={actions}
        ranking={ranking}
        onSelect={openFinding}
        lead={
          lead && (
            <div className="border-border grid gap-3 border-b pb-5">
              <div className="grid gap-1">
                <h2 className="text-title font-semibold">先补这一点</h2>
                {lead.owner.questionIds.length > 0 && (
                  <p className="text-meta text-muted-foreground wrap-anywhere">
                    {lead.owner.questionIds.map((id) => byId.get(id)?.text).join(' ')}
                  </p>
                )}
                <p className="text-body wrap-anywhere">{lead.entry.claim}</p>
              </div>
              <blockquote className="bg-card/75 text-body rounded-item p-3 wrap-anywhere">
                “{lead.quote.quote}”
              </blockquote>
              <p className="text-body wrap-anywhere">{lead.entry.action?.instruction}</p>
              <div className="flex flex-wrap items-center gap-2">
                {leadAction}
                <Button
                  size="sm"
                  variant={leadAction ? 'ghost' : 'primary'}
                  onClick={() => openFinding(lead.entry.id)}
                >
                  看反馈和依据
                </Button>
              </div>
            </div>
          )
        }
      />
      {recordingId && (
        <AudioTimeline
          recordingId={recordingId}
          audioRef={audioRef}
          questions={questions}
          speech={speech}
          byId={byId}
          position={position}
          current={current}
          selection={finding ? location.slice(1) : 'q-' + question.id}
          onSelect={select}
          onClock={onClock}
          onReady={() => {
            if (pendingSeek.current) seek(pendingSeek.current);
          }}
        />
      )}
      <QuestionNav
        questions={questions}
        current={question.id}
        onSelect={(id) => select('q-' + id)}
      />
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <section aria-labelledby="question-feedback-title" className="grid min-w-0 gap-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <h2
              id="question-feedback-title"
              className="text-title flex items-center gap-2 font-semibold"
            >
              <MessageSquareText aria-hidden className="text-primary-soft-foreground size-5" />
              本题反馈
            </h2>
            <span className="text-caption text-subtle-foreground wrap-anywhere">
              {questionName(question)}
              {question.focus ? ' · ' + question.focus : ''}
            </span>
          </div>
          <div key={question.id} className="grid min-w-0 gap-3">
            {visible.map((f) => (
              <FindingCard
                key={f.id}
                entry={f}
                supplementEntry={supplementControls?.[f.id]}
                actionEntry={
                  <ActionEntry
                    activity={f.action?.type}
                    item={itemOf.get(f.id)}
                    findingId={f.id}
                    lesson={
                      <StartLesson
                        projectId={projectId}
                        source={{ kind: 'finding', reviewId, findingId: f.id }}
                      />
                    }
                    retake={retake}
                    leadName={leadName}
                    onOpen={openFinding}
                  />
                }
                audioLabels={f.evidence.map((e) =>
                  evidenceAudioLabel(byId.get(e.utteranceId), Boolean(recordingId)),
                )}
                selected={f.id === finding?.id}
                index={index}
                onLocate={(i) => select('f-' + f.id + (i ? '/' + i : ''))}
              />
            ))}
            {!visible.length && (
              <Card variant="inset" className="text-meta text-muted-foreground">
                {question.answered ? '本题没有保留的反馈。' : '这道题未作答，复盘跳过了评价。'}
              </Card>
            )}
            {withdrawn.length > 0 && (
              <details className="group">
                <summary className="text-meta text-muted-foreground hover:text-foreground flex min-h-8 w-fit cursor-pointer list-none items-center gap-2 px-1">
                  查看已撤回的草稿（{withdrawn.length}）
                  <ChevronDown aria-hidden className="size-4 group-open:rotate-180" />
                </summary>
                <div className="mt-2 grid gap-2">
                  {withdrawn.map((f) => (
                    <FindingCard
                      key={f.id}
                      entry={f}
                      selected={false}
                      index={0}
                      onLocate={() => {}}
                    />
                  ))}
                </div>
              </details>
            )}
          </div>
          {question.answered && (
            <div id="practice-again" className="flex scroll-mt-4 flex-wrap items-center gap-2">
              {!retakeOnCard && retake}
              {comparisons}
            </div>
          )}
          {!!question.supplements?.length && (
            <details className="rounded-item bg-card shadow-card border-card-border border p-3">
              <summary className="text-meta cursor-pointer font-medium">
                本次复盘参考的事后补充（{question.supplements.length}）
              </summary>
              <ul className="mt-3 grid gap-3">
                {question.supplements.map((note) => (
                  <li key={note.id} className="grid gap-1">
                    <Link
                      href={
                        reviewPath(projectId, note.reviewId) +
                        '#s-' +
                        note.findingId +
                        '/' +
                        note.id
                      }
                      className="text-caption text-primary w-fit underline"
                    >
                      来自原复盘 · {supplementLabels[note.kind]}
                    </Link>
                    <p className="text-meta wrap-anywhere whitespace-pre-wrap">{note.text}</p>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
        <TranscriptView
          question={question}
          speech={speech}
          span={span}
          finding={finding}
          current={current}
          onSeek={recordingId ? seek : undefined}
        />
      </div>
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-title font-semibold">今天练到这里</h2>
          <p className="text-meta text-muted-foreground">
            本场已回答 {questions.filter((q) => q.answered).length} 道
          </p>
        </div>
        <Button asChild variant="secondary">
          <Link href={finishUrl}>今天先到这</Link>
        </Button>
      </Card>
    </>
  );
}

/**
 * The action at the foot of a feedback card (O1-17): study suggestions merged for one skill offer
 * a single lesson on their first finding, and the others point to it; an action a retake filled
 * says so.
 */
function ActionEntry({
  activity,
  item,
  findingId,
  lesson,
  retake,
  leadName,
  onOpen,
}: {
  activity?: ReviewActionItem['activity'];
  item?: ReviewActionItem;
  findingId: string;
  lesson: React.ReactNode;
  retake?: React.ReactNode;
  leadName: (findingId: string) => string;
  onOpen: (findingId: string) => void;
}) {
  const lead = item?.activity === 'learn' ? item.findingIds[0]! : findingId;
  const action =
    activity === 'learn' ? (
      lead === findingId ? (
        lesson
      ) : (
        <Button variant="ghost" size="sm" onClick={() => onOpen(lead)}>
          <CornerUpLeft aria-hidden />与{leadName(lead)} 合并为一节短课
        </Button>
      )
    ) : activity === 're_answer' ? (
      retake
    ) : null;
  return item?.state === 'resolved' ? (
    <span className="flex flex-wrap items-center gap-2">
      <span className="text-caption text-success inline-flex items-center gap-1 font-medium">
        <CircleCheck aria-hidden className="size-3.5" />
        复测已补上
      </span>
      {action}
    </span>
  ) : (
    action
  );
}
