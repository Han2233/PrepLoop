'use client';

import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ListChecks,
  MessageCircle,
  Pause,
  Play,
  RotateCcw,
  ScrollText,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import type { CourseTarget } from '@/lib/classroom';
import type { StageStep, StopReason } from '@/lib/classroom-player';
import type { FlowDiagram, SequenceDiagram } from '@/lib/flow-diagram';
import type { LessonWidget } from '@/lib/lesson-widget';
import { diagramView } from '@/lib/narration-sentences';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { FlowFigure } from './flow-graphic';
import { LessonWidgetFrame } from './lesson-widget-frame';
import { SequenceFigure } from './sequence-graphic';
import { StageContext } from './stage-context';
import { useLessonPlayer, type AudioPhase } from './use-lesson-player';

type Chapter = { id: string; title: string };
function stepUrl(id: string, anchor = 'lesson-step', explain = false) {
  const reveal = explain ? '&explain=1' : '';
  return '?step=' + encodeURIComponent(id) + reveal + '#' + anchor;
}

const stopText: Record<StopReason, string> = {
  question: '这一步先试着回答，答完或选择“直接看讲解”后再听。',
  interactive: '试着调一调图里的条件，准备好了再点下一步。',
  end: '讲完了。可以完成学习，或进入课后练习。',
  manual: '本步讲完了。点下一步继续，或打开“自动翻页”。',
};

function TeacherAvatar({ speaking }: { speaking: boolean }) {
  return (
    <span className="relative grid size-11 shrink-0 place-items-center" aria-hidden>
      {speaking && (
        <span className="border-live motion-safe:animate-speaking absolute -inset-1.5 rounded-full border-2" />
      )}
      <span className="bg-avatar text-avatar-foreground text-title grid size-11 place-items-center rounded-full font-extrabold">
        课
      </span>
    </span>
  );
}

function AudioBars({ phase }: { phase: AudioPhase }) {
  if (phase !== 'speaking' && phase !== 'loading') return null;
  return (
    <span aria-hidden className="inline-flex h-3.5 items-end gap-0.5">
      {[0, 1, 2, 3].map((i) => (
        <span
          key={i}
          className={cn(
            'bg-live h-full w-0.5 origin-bottom rounded-full',
            phase === 'speaking' ? 'motion-safe:animate-audio-bar' : 'opacity-60',
          )}
          style={{ animationDelay: `${i * 0.18}s` }}
        />
      ))}
    </span>
  );
}

const stageButton =
  'inline-flex h-9 items-center gap-1.5 rounded-full border border-stage-border bg-stage-surface px-3 text-meta font-medium text-stage-foreground transition-colors hover:bg-stage-surface-hover disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4';

export function LessonReader({
  chapters,
  at,
  steps,
  target,
  rate,
  diagramStepId,
  practiceEnabled,
  visual,
  panel,
  sources,
  chat,
  stageDiagram,
  stageWidget,
  recordProgress,
}: {
  chapters: Chapter[];
  at: number;
  /** Explanation steps in order; the practice chapter has no narration. */
  steps: StageStep[];
  target: CourseTarget;
  rate: number;
  diagramStepId?: string;
  practiceEnabled: boolean;
  visual?: ReactNode;
  panel: ReactNode;
  sources: ReactNode;
  chat?: ReactNode;
  /** The current step's flow or sequence diagram, drawn here so narration can reveal it (O1-23). */
  stageDiagram?: FlowDiagram | SequenceDiagram;
  /** The current step's generated widget (O1-25); its static diagram is the fallback. */
  stageWidget?: LessonWidget;
  /** Saves the chapter the learner is on, so another device can continue from it (O1-26). */
  recordProgress?: (stepId: string) => Promise<unknown>;
}) {
  // A failed save stays silent: losing the position never interrupts the lesson.
  const shownChapter = chapters[at]?.id;
  const recorded = useRef<string | null>(null);
  useEffect(() => {
    if (!shownChapter || !recordProgress || recorded.current === shownChapter) return;
    recorded.current = shownChapter;
    void recordProgress(shownChapter).catch(() => undefined);
  }, [shownChapter, recordProgress]);
  useEffect(() => {
    // Keep the diagram and practice bookmarks from the original single-page reader.
    const url = new URL(window.location.href);
    if (url.hash === '#practice' && !url.searchParams.has('step'))
      window.location.replace(stepUrl('practice', 'practice'));
    if (
      url.hash === '#lesson-diagram' &&
      diagramStepId &&
      (url.searchParams.get('step') !== diagramStepId ||
        (practiceEnabled && !url.searchParams.has('explain')))
    )
      window.location.replace(stepUrl(diagramStepId, 'lesson-diagram', practiceEnabled));
  }, [diagramStepId, practiceEnabled]);
  const player = useLessonPlayer({ steps, at, target, rate });
  const [tab, setTab] = useState<'script' | 'chat'>('script');
  const widgetSummary = useRef<string | null>(null);
  const reportWidget = useCallback((summary: string | null) => {
    widgetSummary.current = summary;
  }, []);
  const stage = useMemo(
    () => ({
      ask: () => {
        setTab('chat');
        player.ask();
      },
      widgetSummary: () => widgetSummary.current,
    }),
    [player],
  );
  const current = chapters[at]!;
  const step = steps[at];
  const stepCount = steps.length;
  const previous = chapters[at - 1];
  const next = chapters[at + 1];
  const { mode, stopped, autoplay } = player.state;
  const speaking = mode === 'playing' && player.phase === 'speaking';
  const status =
    mode === 'playing'
      ? player.phase === 'loading'
        ? '正在准备讲解…'
        : player.phase === 'silent'
          ? '讲解音频未能播放，按阅读时间继续。'
          : '正在讲解'
      : mode === 'paused'
        ? '已暂停'
        : mode === 'asking'
          ? '讲解已暂停，问完可以继续。'
          : stopped
            ? stopText[stopped]
            : step
              ? '点“开始讲解”，老师会边讲边翻页。'
              : '这是课后练习，自己试一试；需要时可以在问答里问。';
  const subtitle = step
    ? step.questionFirst
      ? '先想一想这一步的问题，回答之后再听我讲。'
      : step.narration
    : '最后留一点时间自己练一练。';
  // Sentence pointers reveal and highlight the diagram while narration runs; idle shows it whole.
  const spoken = step && !step.questionFirst && mode !== 'idle' ? player.sentence : null;
  const lines = step && !step.questionFirst && step.sentences.length > 1 ? step.sentences : null;
  const view = stageDiagram && step ? diagramView(step.sentences, spoken, stageDiagram) : {};
  const stageFigure =
    stageDiagram?.kind === 'flow' ? (
      <FlowFigure
        diagram={stageDiagram}
        visible={view.visibleNodes && new Set(view.visibleNodes)}
        focus={view.focusNode}
      />
    ) : stageDiagram?.kind === 'sequence' ? (
      <SequenceFigure
        diagram={stageDiagram}
        visible={view.visibleMessages}
        focus={view.focusMessage}
      />
    ) : null;

  const main =
    mode === 'playing' ? (
      <button type="button" className={cn(stageButton, 'h-10 px-4')} onClick={player.pause}>
        <Pause aria-hidden />
        暂停
      </button>
    ) : mode === 'paused' || mode === 'asking' ? (
      <button
        type="button"
        className="bg-stage-foreground text-stage text-meta inline-flex h-10 items-center gap-1.5 rounded-full px-4 font-semibold [&_svg]:size-4"
        onClick={player.resume}
      >
        <Play aria-hidden />
        继续讲解
      </button>
    ) : (
      <button
        type="button"
        disabled={!step}
        className="bg-stage-foreground text-stage text-meta inline-flex h-10 items-center gap-1.5 rounded-full px-4 font-semibold disabled:opacity-45 [&_svg]:size-4"
        onClick={player.play}
      >
        <Play aria-hidden />
        {stopped && stopped !== 'question' ? '从本步重新讲' : '开始讲解'}
      </button>
    );

  return (
    <StageContext.Provider value={stage}>
      {/* Sized by its container, so the stage also lays out well inside narrower panels. */}
      <div className="@container min-w-0">
        <div className="grid min-w-0 items-start gap-4 @3xl:grid-cols-[minmax(0,1fr)_minmax(15rem,19rem)]">
          <div className="text-meta text-muted-foreground flex min-w-0 items-center gap-3 @3xl:hidden">
            <label htmlFor="lesson-chapter" className="shrink-0">
              课程目录
            </label>
            <select
              id="lesson-chapter"
              className="border-input bg-card text-foreground h-9 min-w-0 flex-1 rounded-lg border px-2"
              value={current.id}
              onChange={(e) => window.location.assign(stepUrl(e.target.value))}
            >
              {chapters.map((chapter, i) => (
                <option key={chapter.id} value={chapter.id}>
                  {chapter.id === 'practice' ? chapter.title : i + 1 + '. ' + chapter.title}
                </option>
              ))}
            </select>
            {diagramStepId && (
              <Link
                href={stepUrl(diagramStepId, 'lesson-diagram', practiceEnabled)}
                prefetch={false}
                className="text-primary-soft-foreground inline-flex min-h-6 shrink-0 items-center gap-1"
              >
                <BookOpen aria-hidden className="size-4" />
                看图示
              </Link>
            )}
          </div>
          <div className="grid min-w-0 gap-4">
            <section
              aria-label="课堂舞台"
              className="bg-stage-gradient text-stage-foreground rounded-card shadow-card grid min-w-0 gap-4 p-4 sm:p-5"
            >
              <div className="flex items-start gap-3">
                <TeacherAvatar speaking={speaking} />
                <div className="grid min-w-0 flex-1 gap-1.5">
                  <p className="text-caption text-stage-muted">
                    {step
                      ? `老师 · 第 ${at + 1} 步 / 共 ${stepCount} 步 · ${step.title}`
                      : '老师 · 课后练习'}
                  </p>
                  <p
                    aria-live="polite"
                    className="bg-card text-foreground rounded-item text-body border-stage-border rounded-tl-sm border px-4 py-3 leading-relaxed wrap-anywhere"
                  >
                    {lines && spoken !== null
                      ? lines.map((line, i) => (
                          <span
                            key={i}
                            className={
                              i === spoken ? 'text-foreground font-medium' : 'text-muted-foreground'
                            }
                          >
                            {line.text}
                          </span>
                        ))
                      : subtitle}
                  </p>
                </div>
              </div>
              {stageWidget ? (
                <div className="bg-card text-foreground rounded-item border-stage-border min-w-0 border p-2 sm:p-3">
                  <LessonWidgetFrame
                    key={step?.id}
                    widget={stageWidget}
                    cues={stageWidget.cues}
                    sentence={spoken}
                    onSummary={reportWidget}
                    fallback={
                      stageFigure ??
                      visual ?? (
                        <p className="text-body px-2 py-4 leading-relaxed">
                          {stageWidget.config.summary}
                        </p>
                      )
                    }
                  />
                </div>
              ) : stageFigure || visual ? (
                <div className="bg-card text-foreground rounded-item border-stage-border min-w-0 border p-2 sm:p-3">
                  {stageFigure ?? visual}
                </div>
              ) : (
                <div className="rounded-item border-stage-border bg-stage-surface grid min-h-28 place-items-center border px-4 py-6 text-center">
                  <p className="text-title font-semibold">{current.title}</p>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className={stageButton}
                  disabled={at === 0}
                  aria-label="上一步"
                  onClick={() => player.go(at - 1)}
                >
                  <SkipBack aria-hidden />
                </button>
                {main}
                <button
                  type="button"
                  className={stageButton}
                  disabled={!step || step.questionFirst}
                  onClick={player.play}
                >
                  <RotateCcw aria-hidden />
                  重听本步
                </button>
                <button
                  type="button"
                  className={stageButton}
                  disabled={at >= stepCount - 1}
                  aria-label="下一步"
                  onClick={() => player.go(at + 1)}
                >
                  <SkipForward aria-hidden />
                </button>
                <button
                  type="button"
                  className={stageButton}
                  onClick={() => {
                    stage.ask();
                    window.setTimeout(
                      () => document.getElementById('classroom-question')?.focus(),
                      0,
                    );
                  }}
                >
                  <MessageCircle aria-hidden />
                  提问
                </button>
                <button
                  type="button"
                  className={stageButton}
                  aria-pressed={autoplay}
                  onClick={() => player.setAutoplay(!autoplay)}
                >
                  <span
                    aria-hidden
                    className={cn(
                      'border-stage-border relative h-4 w-7 rounded-full border',
                      autoplay ? 'bg-live' : 'bg-stage-surface',
                    )}
                  >
                    <span
                      className={cn(
                        'bg-stage-foreground absolute top-0.5 size-2.5 rounded-full transition-[left]',
                        autoplay ? 'left-3.5' : 'left-0.5',
                      )}
                    />
                  </span>
                  自动翻页
                </button>
              </div>
              <p role="status" className="text-caption text-stage-muted flex items-center gap-2">
                <AudioBars phase={mode === 'playing' ? player.phase : 'none'} />
                {status}
                <span className="sr-only">空格键播放或暂停，左右方向键切换步骤。</span>
              </p>
            </section>
            <Card
              id="lesson-step"
              key={current.id}
              className="grid min-w-0 gap-4"
              aria-label={current.title}
            >
              <header className="grid gap-1">
                <p className="text-caption text-muted-foreground">
                  {current.id === 'practice'
                    ? '课程结尾'
                    : '第 ' + (at + 1) + ' 步 · 共 ' + stepCount + ' 步'}
                </p>
                <h2 className="text-heading scroll-mt-5 font-semibold">{current.title}</h2>
              </header>
              {panel}
              <nav
                className="border-border-subtle flex items-center justify-between gap-3 border-t pt-4"
                aria-label="切换学习步骤"
              >
                {previous && (
                  <Button asChild variant="secondary" size="sm">
                    <Link href={stepUrl(previous.id)} scroll={false}>
                      <ArrowLeft aria-hidden />
                      上一步
                    </Link>
                  </Button>
                )}
                {next && (
                  <Button asChild size="sm" className="ml-auto">
                    <Link href={stepUrl(next.id)} scroll={false}>
                      {next.id === 'practice' ? '进入课后练习' : '下一步'}
                      <ArrowRight aria-hidden />
                    </Link>
                  </Button>
                )}
              </nav>
            </Card>
            {sources}
          </div>
          <aside className="grid min-w-0 gap-3 @3xl:sticky @3xl:top-4">
            <div
              role="tablist"
              aria-label="课堂侧栏"
              className="bg-muted grid grid-cols-2 gap-1 rounded-full p-1"
            >
              {(
                [
                  ['script', '讲解词', ScrollText],
                  ['chat', '问答', MessageCircle],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  id={'stage-tab-' + id}
                  aria-selected={tab === id}
                  aria-controls={'stage-panel-' + id}
                  onClick={() => setTab(id)}
                  className={cn(
                    'text-meta inline-flex h-9 items-center justify-center gap-1.5 rounded-full font-medium [&_svg]:size-4',
                    tab === id
                      ? 'bg-card text-foreground shadow-card'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Icon aria-hidden />
                  {label}
                </button>
              ))}
            </div>
            <Card
              role="tabpanel"
              id="stage-panel-script"
              aria-labelledby="stage-tab-script"
              hidden={tab !== 'script'}
              className="gap-2"
            >
              <nav aria-label="课程目录" className="grid gap-1">
                {chapters.map((chapter, i) => {
                  const narration = steps[i]?.narration;
                  const sentenceList = at === i ? lines : null;
                  return (
                    <div key={chapter.id} className="grid gap-1">
                      <Link
                        href={stepUrl(chapter.id)}
                        scroll={false}
                        aria-current={at === i ? 'step' : undefined}
                        className={cn(
                          'rounded-item grid gap-1 px-3 py-2',
                          at === i
                            ? 'bg-primary-soft text-primary-soft-foreground'
                            : 'hover:bg-muted',
                        )}
                      >
                        <span className="text-meta flex items-baseline gap-2 font-medium">
                          {chapter.id === 'practice' ? (
                            <ListChecks aria-hidden className="size-4 shrink-0 self-center" />
                          ) : (
                            <span aria-hidden className="w-4 shrink-0 tabular-nums">
                              {i + 1}.
                            </span>
                          )}
                          {chapter.title}
                        </span>
                        {(narration || steps[i]?.questionFirst) && !sentenceList && (
                          <span
                            className={cn(
                              'text-caption leading-relaxed',
                              at === i ? 'text-primary-soft-foreground' : 'text-muted-foreground',
                            )}
                          >
                            {steps[i]?.questionFirst ? '先作答，再听讲解。' : narration}
                          </span>
                        )}
                      </Link>
                      {sentenceList && (
                        <ol
                          aria-label="本步讲解词，点一句从这里讲"
                          className="grid gap-0.5 px-2 pb-1"
                        >
                          {sentenceList.map((line, k) => (
                            <li key={k}>
                              <button
                                type="button"
                                onClick={() => player.seek(k)}
                                aria-current={spoken === k ? 'true' : undefined}
                                className={cn(
                                  'text-caption w-full rounded-lg px-2 py-1 text-left leading-relaxed',
                                  spoken === k
                                    ? 'bg-primary-soft text-primary-soft-foreground font-medium'
                                    : 'text-muted-foreground hover:bg-muted',
                                )}
                              >
                                {line.text}
                              </button>
                            </li>
                          ))}
                        </ol>
                      )}
                    </div>
                  );
                })}
              </nav>
              {diagramStepId && (
                <Link
                  href={stepUrl(diagramStepId, 'lesson-diagram', practiceEnabled)}
                  prefetch={false}
                  className="text-meta text-primary-soft-foreground inline-flex min-h-6 w-fit items-center gap-2 px-3"
                >
                  <BookOpen aria-hidden className="size-4" />
                  看图示
                </Link>
              )}
            </Card>
            <div
              role="tabpanel"
              id="stage-panel-chat"
              aria-labelledby="stage-tab-chat"
              hidden={tab !== 'chat'}
            >
              {chat}
            </div>
          </aside>
        </div>
      </div>
    </StageContext.Provider>
  );
}
