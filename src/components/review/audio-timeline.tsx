import { AudioLines, MessageCircle } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { audioMarks, placeMarks, rangeLabel, type AudioMark } from '@/lib/review-audio';
import type { ReportQuestion, ReportSpeech } from '@/lib/review-detail';
import { timeLabel } from '@/lib/transcript-correction';
import { cn } from '@/lib/utils';
import { Card } from '../ui/card';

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
  const [duration, setDuration] = useState(0),
    [failed, setFailed] = useState(false);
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
  return (
    <Card aria-label="录音回放" className="grid min-w-0 gap-4">
      <header className="flex items-center justify-between gap-2">
        <h2 className="text-title flex items-center gap-2 font-semibold">
          <AudioLines className="text-primary size-5" aria-hidden />
          录音回放
        </h2>
        {duration > 0 && (
          <span className="text-caption text-muted-foreground tabular-nums">
            {timeLabel(position ?? 0)} / {timeLabel(duration)}
          </span>
        )}
      </header>
      <audio
        ref={audioRef}
        aria-label="播放面试录音"
        className="w-full"
        controls
        preload="metadata"
        src={'/api/media/' + recordingId}
        onLoadedMetadata={() => {
          setFailed(false);
          onReady();
        }}
        onError={() => setFailed(true)}
        onPlay={(e) => onClock(e.currentTarget, true)}
        onTimeUpdate={(e) => onClock(e.currentTarget, !e.currentTarget.paused)}
        onSeeked={(e) => onClock(e.currentTarget, true)}
      />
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
                <div className="bg-muted relative h-4 overflow-hidden rounded-full">
                  {speech.map((u) => {
                    const r = u.range;
                    if (u.role !== role || !r || r.startMs >= duration) return null;
                    return (
                      <span
                        key={u.id}
                        title={rangeLabel(r)}
                        className={cn(
                          'absolute inset-y-0 rounded-full',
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
