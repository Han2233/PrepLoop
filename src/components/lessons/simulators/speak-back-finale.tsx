'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Lightbulb,
  Mic,
  Send,
  ShieldAlert,
} from 'lucide-react';
import {
  speakBackGradeSchema,
  type InterviewTrap,
  type SpeakBackDrill,
  type SpeakBackGrade,
} from '@/lib/lesson-v2';
import { cn } from '@/lib/utils';
import { Button } from '../../ui/button';
import { Card } from '../../ui/card';

export function SpeakBackFinale({
  lessonId,
  traps,
  drill,
  practiceHref,
  practiceLabel = '去同题实战 / 复测',
}: {
  lessonId: string;
  traps: InterviewTrap[];
  drill: SpeakBackDrill;
  practiceHref: string;
  practiceLabel?: string;
}) {
  const [openTraps, setOpenTraps] = useState<Record<number, boolean>>({});
  const [answer, setAnswer] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [grade, setGrade] = useState<SpeakBackGrade | null>(null);
  const [error, setError] = useState('');
  const [showSample, setShowSample] = useState(false);

  const visibleTraps = traps.slice(0, 3);

  function toggleTrap(index: number) {
    setOpenTraps((prev) => ({ ...prev, [index]: !prev[index] }));
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = answer.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const response = await fetch(`/api/lessons/${encodeURIComponent(lessonId)}/speak-back`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answer: trimmed }),
      });
      if (!response.ok) {
        throw new Error('request_failed');
      }
      const json: unknown = await response.json();
      const parsed = speakBackGradeSchema.safeParse(json);
      if (!parsed.success) {
        throw new Error('invalid_payload');
      }
      setGrade(parsed.data);
    } catch {
      setError('暂时未能完成口述核对，请稍后重试，或先对照参考强答自查。');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section aria-label="面试高频追问与口述通关" className="grid min-w-0 gap-4">
      <Card className="grid min-w-0 gap-3">
        <div className="flex items-center gap-2">
          <ShieldAlert aria-hidden className="text-status-gap size-5 shrink-0" />
          <h2 className="text-title font-semibold">面试官高频坑题（先想再翻牌）</h2>
        </div>
        <p className="text-meta text-muted-foreground">
          点开每道追问，对比容易失分的弱答与抓住核心信号的强答。
        </p>
        <div className="grid gap-2.5">
          {visibleTraps.map((trap, index) => {
            const expanded = Boolean(openTraps[index]);
            return (
              <div
                key={index}
                className="border-border bg-background rounded-item overflow-hidden border"
              >
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => toggleTrap(index)}
                  className="hover:bg-muted/60 flex w-full items-start justify-between gap-3 px-4 py-3 text-left transition-colors"
                >
                  <div className="grid gap-1">
                    <span className="text-caption text-subtle-foreground tabular-nums">
                      高频追问 {index + 1}
                    </span>
                    <span className="text-body font-semibold wrap-anywhere">
                      {trap.trapQuestion}
                    </span>
                  </div>
                  <ChevronDown
                    aria-hidden
                    className={cn(
                      'text-muted-foreground mt-1 size-4 shrink-0 transition-transform',
                      expanded && 'rotate-180',
                    )}
                  />
                </button>
                {expanded && (
                  <div className="border-border-subtle bg-card grid gap-3 border-t p-4">
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <div className="bg-status-gap-soft rounded-item grid gap-1 p-3">
                        <span className="text-caption text-status-gap font-semibold">常见弱答</span>
                        <p className="text-meta text-foreground leading-relaxed wrap-anywhere">
                          {trap.weakAnswer}
                        </p>
                      </div>
                      <div className="bg-status-demonstrated-soft rounded-item grid gap-1 p-3">
                        <span className="text-caption text-status-demonstrated font-semibold">
                          高信号强答
                        </span>
                        <p className="text-meta text-foreground leading-relaxed wrap-anywhere">
                          {trap.strongAnswer}
                        </p>
                      </div>
                    </div>
                    <p className="text-meta text-muted-foreground leading-relaxed">
                      <span className="text-foreground font-medium">为什么这样问：</span>
                      {trap.why}
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      <Card className="grid min-w-0 gap-4">
        <div className="flex items-center gap-2">
          <Mic aria-hidden className="text-primary-soft-foreground size-5 shrink-0" />
          <h2 className="text-title font-semibold">60 秒口述复述</h2>
        </div>
        <p className="text-body leading-relaxed wrap-anywhere">{drill.prompt}</p>

        <form onSubmit={handleSubmit} className="grid gap-3">
          <label htmlFor={`speak-back-${lessonId}`} className="text-meta font-medium">
            用自己的话写下 60 秒口述要点
          </label>
          <textarea
            id={`speak-back-${lessonId}`}
            rows={4}
            maxLength={2400}
            value={answer}
            disabled={submitting}
            onChange={(e) => setAnswer(e.target.value)}
            placeholder="建议按：目标与约束 → 核心取舍 → 落地验证结果 来组织…"
            className="border-input bg-background text-body w-full resize-y rounded-lg border px-3 py-2 leading-relaxed"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" disabled={submitting || !answer.trim()}>
              <Send aria-hidden />
              {submitting ? '正在核对要点…' : '核对口述要点'}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              aria-expanded={showSample}
              onClick={() => setShowSample((v) => !v)}
            >
              {showSample ? '收起参考强答' : '查看参考强答'}
            </Button>
            <Button asChild size="sm" variant="soft" className="ml-auto">
              <Link href={practiceHref}>
                {practiceLabel}
                <ArrowRight aria-hidden />
              </Link>
            </Button>
          </div>
        </form>

        {error && (
          <p role="alert" className="text-meta text-error-foreground">
            {error}
          </p>
        )}

        {grade && (
          <div
            role="status"
            aria-live="polite"
            className="border-border bg-background rounded-item grid gap-3 border p-4"
          >
            {grade.hitSignals.length > 0 && (
              <div className="grid gap-1.5">
                <span className="text-caption text-status-demonstrated font-semibold">
                  已覆盖要点
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {grade.hitSignals.map((signal) => (
                    <span
                      key={signal}
                      className="bg-status-demonstrated-soft text-status-demonstrated text-caption inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium"
                    >
                      <CheckCircle2 aria-hidden className="size-3.5 shrink-0" />
                      {signal}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {grade.missedSignals.length > 0 && (
              <div className="grid gap-1.5">
                <span className="text-caption text-status-gap font-semibold">待补齐要点</span>
                <div className="flex flex-wrap gap-1.5">
                  {grade.missedSignals.map((signal) => (
                    <span
                      key={signal}
                      className="bg-status-gap-soft text-status-gap text-caption inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium"
                    >
                      <CircleAlert aria-hidden className="size-3.5 shrink-0" />
                      {signal}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <p className="text-meta text-foreground bg-muted rounded-item flex items-start gap-2 p-3 leading-relaxed">
              <Lightbulb aria-hidden className="text-primary mt-0.5 size-4 shrink-0" />
              <span>{grade.polishTip}</span>
            </p>
          </div>
        )}

        {showSample && (
          <div className="bg-muted rounded-item grid gap-2 p-3 sm:p-4">
            <span className="text-caption text-muted-foreground font-semibold">参考强答示范</span>
            <p className="text-body leading-relaxed whitespace-pre-line">
              {drill.sampleStrongAnswer}
            </p>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {drill.keySignals.map((signal) => (
                <span
                  key={signal}
                  className="bg-card border-border text-caption text-muted-foreground rounded-full border px-2.5 py-0.5"
                >
                  {signal}
                </span>
              ))}
            </div>
          </div>
        )}
      </Card>
    </section>
  );
}
