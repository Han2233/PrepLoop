import { AudioLines, MessageCircle, Pause, Play, RotateCcw, RotateCw } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from 'react';
import { audioMarks, placeMarks, rangeLabel, type AudioMark } from '@/lib/review-audio';
import type { ReportQuestion, ReportSpeech } from '@/lib/review-detail';
import { timeLabel } from '@/lib/transcript-correction';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { Card } from '../ui/card';

export const PLAYBACK_SPEEDS = [1, 1.25, 1.5, 2] as const;

/** Maps a pointer X coordinate over a timeline track to a clamped millisecond timestamp. */
export function pointerRatioToMs(
  clientX: number,
  rect: { left: number; width: number },
  durationMs: number,
): number {
  if (rect.width <= 0 || durationMs <= 0) return 0;
  const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  return Math.round(ratio * durationMs);
}

/** Cached metadata can arrive before React subscribes to media events. */
export function observeDuration(
  audio: EventTarget & { duration: number },
  update: (ms: number) => void,
) {
  const read = () =>
    update(
      Number.isFinite(audio.duration) && audio.duration > 0 ? Math.round(audio.duration * 1000) : 0,
    );
  audio.addEventListener('durationchange', read);
  audio.addEventListener('loadedmetadata', read);
  read();
  return () => {
    audio.removeEventListener('durationchange', read);
    audio.removeEventListener('loadedmetadata', read);
  };
}

function MarkRow({
  marks,
  duration,
  width,
  topic,
  selection,
  onSelect,
}: {
  marks: AudioMark[];
  duration: number;
  width: number;
  topic?: boolean;
  selection: string;
  onSelect: (fragment: string) => void;
}) {
  const placed = useMemo(
    () => placeMarks(marks, duration, width, topic ? 38 : 24),
    [marks, duration, width, topic],
  );
  const lanes = placed.reduce((count, p) => Math.max(count, p.lane + 1), 1);
  return (
    <div className="relative" style={{ height: lanes * 26 }}>
      {placed.map(({ mark, lane, left }, i) => {
        const selected = mark.fragment === selection;
        const name = mark.title + ' · ' + rangeLabel(mark.range);
        const start = (mark.range.startMs / duration) * 100,
          length = ((Math.min(duration, mark.range.endMs) - mark.range.startMs) / duration) * 100;
        return (
          <div
            key={mark.fragment}
            className="pointer-events-none absolute inset-x-0 h-6"
            style={{ top: lane * 26 }}
          >
            {(!topic || mark.range.precision === 'chunk') && (
              <span
                aria-hidden
                className={cn(
                  'absolute inset-y-2 rounded-full',
                  selected ? 'bg-primary/40' : topic ? 'bg-muted' : 'bg-marker/30',
                )}
                style={{ left: start + '%', width: length + '%' }}
              />
            )}
            <button
              type="button"
              onClick={() => onSelect(mark.fragment)}
              title={name}
              aria-label={name}
              aria-pressed={selected}
              className={cn(
                'text-caption pointer-events-auto absolute top-0 inline-flex h-6 min-w-6 items-center justify-center rounded-full font-semibold tabular-nums',
                topic ? 'px-1.5' : 'hover:bg-muted',
                selected
                  ? 'bg-primary text-primary-foreground'
                  : topic
                    ? 'bg-muted text-muted-foreground hover:text-foreground'
                    : 'text-foreground',
              )}
              style={{ left }}
            >
              {topic ? (
                mark.label
              ) : (
                <>
                  <MessageCircle
                    aria-hidden
                    className={cn(
                      'size-3.5',
                      selected ? 'fill-primary' : 'fill-marker text-marker',
                    )}
                  />
                  <span className="sr-only">反馈 {i + 1}</span>
                </>
              )}
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function AudioTimeline({
  recordingId,
  audioRef,
  speech,
  questions,
  byId,
  position,
  current,
  selection,
  onSelect,
  onClock,
  onReady,
}: {
  recordingId: string;
  audioRef: RefObject<HTMLAudioElement | null>;
  speech: ReportSpeech[];
  questions: ReportQuestion[];
  byId: Map<string, ReportSpeech>;
  position: number | null;
  current: ReportSpeech[];
  selection: string;
  onSelect: (fragment: string) => void;
  onClock: (audio: HTMLAudioElement, navigate: boolean) => void;
  onReady: () => void;
}) {
  const [duration, setDuration] = useState(0);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof PLAYBACK_SPEEDS)[number]>(1);
  const area = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const { topics, feedback } = useMemo(() => audioMarks(questions, byId), [questions, byId]);
  const hasRanges = speech.some((u) => u.range);

  useEffect(() => {
    const audio = audioRef.current;
    if (audio) return observeDuration(audio, setDuration);
  }, [audioRef, recordingId]);

  useEffect(() => {
    const plot = area.current;
    if (!plot) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.observe(plot);
    return () => observer.disconnect();
  }, [hasRanges, duration, failed]);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || failed) return;
    if (audio.paused) {
      void audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  }, [audioRef, failed]);

  const skipBy = useCallback(
    (deltaSeconds: number) => {
      const audio = audioRef.current;
      if (!audio || failed) return;
      const maxSeconds =
        Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : duration / 1000;
      const next = Math.max(0, Math.min(maxSeconds || Infinity, audio.currentTime + deltaSeconds));
      audio.currentTime = next;
      onClock(audio, true);
    },
    [audioRef, duration, failed, onClock],
  );

  const changeSpeed = useCallback(
    (nextSpeed: (typeof PLAYBACK_SPEEDS)[number]) => {
      setSpeed(nextSpeed);
      const audio = audioRef.current;
      if (audio) audio.playbackRate = nextSpeed;
    },
    [audioRef],
  );

  const seekAtPointer = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      const audio = audioRef.current;
      if (!audio || failed || duration <= 0) return;
      const ms = pointerRatioToMs(
        event.clientX,
        event.currentTarget.getBoundingClientRect(),
        duration,
      );
      audio.currentTime = ms / 1000;
      onClock(audio, true);
    },
    [audioRef, duration, failed, onClock],
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (event.key === ' ') {
        if (target?.tagName === 'BUTTON') return;
        event.preventDefault();
        togglePlay();
      } else if (event.key === 'j' || event.key === 'J') {
        event.preventDefault();
        skipBy(-10);
      } else if (event.key === 'l' || event.key === 'L') {
        event.preventDefault();
        skipBy(10);
      }
    },
    [skipBy, togglePlay],
  );

  const elapsedMs = position ?? 0;

  return (
    <Card
      aria-label="录音回放"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className="grid min-w-0 gap-4 focus-visible:outline-none"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-title flex items-center gap-2 font-semibold">
          <AudioLines className="text-primary size-5" aria-hidden />
          录音回放
        </h2>
        <span className="text-caption text-muted-foreground font-medium tabular-nums">
          {timeLabel(elapsedMs)} / {duration > 0 ? timeLabel(duration) : '--:--'}
        </span>
      </header>

      <audio
        ref={audioRef}
        aria-label="播放面试录音"
        className="sr-only"
        preload="metadata"
        src={'/api/media/' + recordingId}
        onLoadedMetadata={(e) => {
          setFailed(false);
          e.currentTarget.playbackRate = speed;
          onReady();
        }}
        onError={() => setFailed(true)}
        onPlay={(e) => {
          setPlaying(true);
          onClock(e.currentTarget, true);
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(e) => onClock(e.currentTarget, !e.currentTarget.paused)}
        onSeeked={(e) => onClock(e.currentTarget, true)}
      />

      {!failed && (
        <div className="bg-muted/70 rounded-item flex flex-wrap items-center justify-between gap-3 px-3 py-2">
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="primary"
              aria-label={playing ? '暂停' : '播放'}
              onClick={togglePlay}
            >
              {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
              {playing ? '暂停' : '播放'}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-label="后退 10 秒"
              title="后退 10 秒（J）"
              onClick={() => skipBy(-10)}
            >
              <RotateCcw aria-hidden />
              -10s
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-label="前进 10 秒"
              title="前进 10 秒（L）"
              onClick={() => skipBy(10)}
            >
              <RotateCw aria-hidden />
              +10s
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="播放倍速"
              className="bg-card flex gap-0.5 rounded-full p-0.5"
            >
              {PLAYBACK_SPEEDS.map((rate) => {
                const active = speed === rate;
                return (
                  <button
                    key={rate}
                    type="button"
                    aria-pressed={active}
                    onClick={() => changeSpeed(rate)}
                    className={cn(
                      'text-caption rounded-full px-2 py-0.5 font-semibold tabular-nums transition-colors',
                      active
                        ? 'bg-primary-soft text-primary-soft-foreground'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {rate.toFixed(rate % 1 === 0 ? 1 : rate === 1.5 ? 1 : 2)}x
                  </button>
                );
              })}
            </div>
            <span className="text-caption text-subtle-foreground hidden sm:inline">
              Space 播放 · J / L ±10s
            </span>
          </div>
        </div>
      )}

      {failed ? (
        <p className="text-meta text-error-foreground">录音暂时无法播放，仍可查看下方问答原文。</p>
      ) : !hasRanges ? (
        <p className="text-meta text-muted-foreground">这份转写没有时间信息，可回放整段录音。</p>
      ) : (
        duration > 0 && (
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5">
            <span className="text-caption text-muted-foreground">问题</span>
            <div ref={area} className="min-w-0">
              {width > 0 && (
                <MarkRow
                  marks={topics}
                  topic
                  duration={duration}
                  width={width}
                  selection={selection}
                  onSelect={onSelect}
                />
              )}
            </div>
            {(['interviewer', 'candidate'] as const).map((role) => (
              <div className="contents" key={role}>
                <span className="text-caption text-muted-foreground">
                  {role === 'candidate' ? '候选人' : '面试官'}
                </span>
                <div
                  role="slider"
                  tabIndex={0}
                  aria-label={
                    (role === 'candidate' ? '候选人' : '面试官') + '轨道，点击跳转播放位置'
                  }
                  aria-valuemin={0}
                  aria-valuemax={Math.round(duration / 1000)}
                  aria-valuenow={Math.round(elapsedMs / 1000)}
                  onPointerDown={seekAtPointer}
                  className="bg-muted relative h-4 cursor-pointer overflow-hidden rounded-full"
                >
                  {speech.map((u) => {
                    const r = u.range;
                    if (u.role !== role || !r || r.startMs >= duration) return null;
                    return (
                      <span
                        key={u.id}
                        title={rangeLabel(r)}
                        className={cn(
                          'pointer-events-none absolute inset-y-0 rounded-full',
                          role === 'candidate' ? 'bg-speaker-candidate' : 'bg-speaker-interviewer',
                          r.precision === 'chunk' &&
                            'border-foreground/50 border border-dashed opacity-65',
                        )}
                        style={{
                          left: (100 * r.startMs) / duration + '%',
                          width: (100 * (Math.min(duration, r.endMs) - r.startMs)) / duration + '%',
                        }}
                      />
                    );
                  })}
                  {position !== null && (
                    <span
                      aria-hidden
                      className="bg-primary ring-card pointer-events-none absolute inset-y-0 w-0.5 ring-1"
                      style={{ left: Math.min(99.8, (100 * position) / duration) + '%' }}
                    />
                  )}
                </div>
              </div>
            ))}
            {feedback.length > 0 && (
              <>
                <span className="text-caption text-muted-foreground">反馈</span>
                <MarkRow
                  marks={feedback}
                  width={width}
                  duration={duration}
                  selection={selection}
                  onSelect={onSelect}
                />
              </>
            )}
            <div aria-hidden />
            <div
              aria-hidden
              className="text-caption text-subtle-foreground flex justify-between tabular-nums"
            >
              <span>0:00</span>
              <span>{timeLabel(duration / 2)}</span>
              <span>{timeLabel(duration)}</span>
            </div>
          </div>
        )
      )}
      {current.length > 0 && (
        <div className="border-primary text-meta grid gap-1 border-l-2 pl-3">
          <span className="text-caption text-muted-foreground">
            {current.some((u) => u.range?.precision === 'chunk')
              ? '当前分块内的发言'
              : '当前位置的发言'}
          </span>
          {current.map((u) => (
            <p key={u.id} className="wrap-anywhere">
              {u.text}
            </p>
          ))}
        </div>
      )}
    </Card>
  );
}
