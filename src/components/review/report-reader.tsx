'use client';

import {
  ChevronDown,
  CircleDashed,
  CornerDownRight,
  ListTree,
  MessageSquareText,
  Tag,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { supplementLabels } from '@/lib/fact-supplement';
import {
  reviewPath,
  questionName,
  type ReportQuestion,
  type ReportSpeech,
} from '@/lib/review-detail';
import { cn } from '@/lib/utils';
import { Card } from '../ui/card';
import { evidenceAudioLabel, questionRange, speechAt, type SpeechRange } from '@/lib/review-audio';
import { AudioTimeline } from './audio-timeline';
import { ReportOverview } from './report-overview';
import { StartLesson } from '../lessons/start-lesson';
import { FindingCard } from './finding-card';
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

export function ReportReader({
  projectId,
  reviewId,
  questions,
  speech,
  supplementControls,
  retakeControls,
  recordingId,
}: {
  projectId: string;
  reviewId: string;
  questions: ReportQuestion[];
  speech: ReportSpeech[];
  supplementControls?: Record<string, React.ReactNode>;
  retakeControls?: Record<string, React.ReactNode>;
  recordingId?: string | null;
}) {
  const location = useSyncExternalStore(subscribe, hash, initialHash);
  const [fragment, number] = location.slice(1).split('/');
  const anchor =
    questions.find(
      (q) =>
        fragment === 'q-' + q.id ||
        q.findings.some((f) => fragment === 'f-' + f.id || fragment === 's-' + f.id),
    ) ?? questions[0];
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
    if (anchoredFinding) {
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
  useEffect(locateAnchor, [location, locateAnchor]);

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
  const visible = question.findings.filter((f) => f.verdict !== 'withdraw');
  const withdrawn = question.findings.filter((f) => f.verdict === 'withdraw');
  const skills = [...new Set(question.findings.map((f) => f.skill).filter(Boolean))];
  return (
    <>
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
      <ReportOverview questions={questions} onSelect={(id) => select('f-' + id)} />
      <section className="grid min-w-0 gap-4" aria-label="逐题复盘">
        <div className="grid gap-3">
          <h2 className="text-title flex items-center gap-2 font-semibold">
            <ListTree aria-hidden className="text-primary size-5" />
            逐题复盘
          </h2>
          <nav aria-label="选择主问题或追问" className="flex flex-wrap gap-2">
            {questions
              .filter((q) => !q.followUp)
              .map((main) => (
                <div
                  key={main.id}
                  className="rounded-item border-border bg-card flex max-w-full flex-wrap items-center gap-0.5 border p-1"
                >
                  {questions
                    .filter((q) => q.main === main.main)
                    .map((q) => (
                      <button
                        key={q.id}
                        title={q.focus ?? undefined}
                        type="button"
                        aria-label={questionName(q) + (q.answered ? '' : '，未作答')}
                        aria-pressed={q.id === question.id}
                        onClick={() => select('q-' + q.id)}
                        className={cn(
                          'text-meta inline-flex min-h-8 items-center gap-1 rounded-full px-3 font-medium',
                          q.id === question.id
                            ? 'bg-primary text-primary-foreground'
                            : 'text-muted-foreground hover:bg-muted',
                        )}
                      >
                        {q.followUp > 0 && <CornerDownRight aria-hidden className="size-3.5" />}
                        {q.followUp ? '追问 ' + q.followUp : '主问题 ' + q.main}
                        {!q.answered && <CircleDashed aria-hidden className="size-3.5" />}
                      </button>
                    ))}
                </div>
              ))}
          </nav>
        </div>
        <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div className="grid min-w-0 gap-3">
            <TranscriptView
              question={question}
              speech={speech}
              span={span}
              finding={finding}
              current={current}
              onSeek={recordingId ? seek : undefined}
            />
            {retakeControls?.[question.id]}
            {!!question.supplements?.length && (
              <details className="rounded-item border-border bg-card border p-3">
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
            {skills.length > 0 && (
              <p className="text-caption text-muted-foreground flex flex-wrap items-center gap-2 px-2">
                <Tag aria-hidden className="size-3.5" />
                相关技能
                {skills.map((s) => (
                  <span key={s} className="bg-muted rounded-full px-2 py-0.5">
                    {s}
                  </span>
                ))}
              </p>
            )}
          </div>
          <Card aria-label="本题评价" className="grid min-w-0 gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-title flex items-center gap-2 font-semibold">
                <MessageSquareText aria-hidden className="text-muted-foreground size-5" />
                本题评价
              </h3>
              <span className="text-caption text-muted-foreground">{questionName(question)}</span>
            </div>
            <div key={question.id} className="grid gap-3">
              {visible.map((f) => (
                <FindingCard
                  key={f.id}
                  entry={f}
                  supplementEntry={supplementControls?.[f.id]}
                  lessonEntry={
                    f.action?.type === 'learn' && (
                      <StartLesson
                        projectId={projectId}
                        source={{ kind: 'finding', reviewId, findingId: f.id }}
                      />
                    )
                  }
                  audioLabel={evidenceAudioLabel(
                    byId.get(f.evidence[f.id === finding?.id ? index : 0]?.utteranceId ?? ''),
                    Boolean(recordingId),
                  )}
                  selected={f.id === finding?.id}
                  index={index}
                  onLocate={(i) => select('f-' + f.id + (i ? '/' + i : ''))}
                />
              ))}
              {!visible.length && (
                <p className="text-meta text-muted-foreground">
                  {question.answered ? '本题没有保留的评价。' : '这道题未作答，复盘跳过了评价。'}
                </p>
              )}
              {withdrawn.length > 0 && (
                <details className="group">
                  <summary className="text-meta text-muted-foreground flex cursor-pointer list-none items-center gap-2">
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
          </Card>
        </div>
      </section>
    </>
  );
}
