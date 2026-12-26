'use client';

import { useEffect } from 'react';
import { z } from 'zod';

const key = 'preploop.lesson.timing';
const record = z.object({
  lessonId: z.uuid(),
  start: z.number(),
  path: z.enum(['public', 'open']),
  timings: z.record(z.string(), z.number()),
});

// A per-tab, single-click stopwatch. No network transmission or lesson text.
export function beginLessonTiming(lessonId: string, start: number, path: 'public' | 'open') {
  try {
    sessionStorage.setItem(
      key,
      JSON.stringify({ lessonId, start, path, timings: { request: Date.now() - start } }),
    );
  } catch {
    /* Storage can be disabled. */
  }
}
type Stage = 'source' | 'opening' | 'warmup' | 'waiting' | 'full';

export function LessonMetrics({ lessonId, stage }: { lessonId: string; stage: Stage }) {
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    let active = true;
    const visible = new IntersectionObserver((entries) => {
      if (!active || document.visibilityState !== 'visible') return;
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const target = entry.target;
        const name = target.hasAttribute('data-lesson-exercise') ? 'exercise' : stage;
        if (name === 'exercise' && target.matches(':disabled')) continue;
        try {
          const r = record.parse(JSON.parse(sessionStorage.getItem(key) ?? 'null'));
          if (r.lessonId !== lessonId || Date.now() - r.start > 3600000) continue;
          const elapsed = Math.max(0, Date.now() - r.start);
          const kind = target.getAttribute('data-lesson-exercise');
          const markers = kind === 'recall' || kind === 'variant' ? [name, kind] : [name];
          for (const marker of markers) {
            if (marker in r.timings) continue;
            r.timings[marker] = elapsed;
            sessionStorage.setItem(key, JSON.stringify(r));
            performance.mark('lesson.' + marker, { detail: { elapsed, path: r.path } });
          }
        } catch {
          /* Measurement never gates reading or answering. */
        }
      }
    });
    const watch = () => {
      visible.disconnect();
      const target = document.querySelector(
        stage === 'source'
          ? '[data-lesson-source]'
          : stage === 'opening'
            ? '[data-lesson-opening]'
            : stage === 'warmup'
              ? '[data-lesson-warmup]'
              : stage === 'full'
                ? '#lesson-step'
                : 'h1',
      );
      if (target) visible.observe(target);
      for (const field of document.querySelectorAll('[data-lesson-exercise]'))
        visible.observe(field);
    };
    watch();
    document.addEventListener('visibilitychange', watch);
    const mutations = new MutationObserver(watch);
    const container = document.querySelector('[data-lesson-ready]')?.closest('article');
    if (container)
      mutations.observe(container, {
        childList: true,
        attributes: true,
        attributeFilter: ['disabled'],
        subtree: true,
      });
    return () => {
      active = false;
      visible.disconnect();
      mutations.disconnect();
      document.removeEventListener('visibilitychange', watch);
    };
  }, [lessonId, stage]);
  return null;
}
