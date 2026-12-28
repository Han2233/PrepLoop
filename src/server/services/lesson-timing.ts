import { z } from 'zod';
import type { CallContext } from '../ai/call-record';

const duration = z.int().nonnegative().default(0);
const phase = z.enum(['audit', 'challenge', 'revise', 'listen', 'patch', 'practice']);
function phaseOf(purpose: Parameters<NonNullable<CallContext['beforeCall']>>[0]) {
  if (purpose === 'lesson.audit') return 'audit';
  if (purpose === 'lesson.challenge') return 'challenge';
  if (purpose === 'lesson.revise') return 'revise';
  if (purpose === 'lesson.listen') return 'listen';
  if (purpose === 'lesson.patch') return 'patch';
  if (['lesson.transfer', 'lesson.solve_choice', 'lesson.check_choice'].includes(purpose))
    return 'practice';
}
export const leaseMs = 360_000;
export const v2LessonLeaseMs = 90_000;
const saved = z.object({
  history: z.partialRecord(phase, z.array(z.int().nonnegative()).max(8)).default({}),
  pausedBefore: phase.optional(),

  activeMs: duration,
  previewMs: z.int().nonnegative().optional(),
  planMs: duration,
  sourcesMs: duration,
  authorMs: duration,
  auditMs: duration,
  repairMs: duration,
  invalidMs: duration,
  otherMs: duration,
  interruptedMs: duration,
  attempts: duration,
  providerTimeouts: duration,
  truncations: duration,
});

// Accumulate completed attempts, not time between user-initiated resumes.
// Parallel calls overlap. Their summed latencies are not the user's waiting time.
export function lessonClock(previous: unknown, now: () => number = Date.now) {
  const start = now();
  const metrics = saved.parse(previous ?? {});
  const record: NonNullable<CallContext['onLessonAttempt']> = ({
    latencyMs: ms,
    purpose,
    status,
    errorCode,
    providerErrorType,
  }) => {
    metrics.attempts++;
    const stage = phaseOf(purpose);
    if (stage && status === 'succeeded') {
      metrics.history[stage] = [...(metrics.history[stage] ?? []), ms].slice(-8);
    }
    if (status !== 'succeeded') {
      if (errorCode === 'truncated') metrics.truncations++;
      if (errorCode === 'provider_error' && providerErrorType === 'timeout')
        metrics.providerTimeouts++;
      if (
        errorCode === 'invalid_schema' ||
        errorCode === 'invalid_json' ||
        errorCode === 'truncated'
      )
        metrics.invalidMs += ms;
      else metrics.interruptedMs += ms;
    } else if (purpose === 'lesson.plan') metrics.planMs += ms;
    else if (purpose === 'lesson.select_sources') metrics.sourcesMs += ms;
    else if (purpose === 'lesson.generate' || purpose === 'lesson.opening') metrics.authorMs += ms;
    else if (
      purpose === 'lesson.audit' ||
      purpose === 'lesson.listen' ||
      purpose === 'lesson.challenge' ||
      purpose === 'lesson.audit_opening'
    )
      metrics.auditMs += ms;
    else if (purpose === 'lesson.patch' || purpose === 'lesson.revise') metrics.repairMs += ms;
    else metrics.otherMs += ms;
  };
  delete metrics.pausedBefore;
  return {
    // Use only completed calls in this job. A short stage can still fit after
    // a slow audit. Do not require a full median on variable model runtimes.
    canStart: (purpose: Parameters<NonNullable<CallContext['beforeCall']>>[0]) => {
      const stage = phaseOf(purpose);
      if (!stage) return true;
      const times = [...(metrics.history[stage] ?? [])].sort((a, b) => a - b);
      const estimate = times[Math.floor((times.length - 1) / 2)] ?? 0;
      const remaining = leaseMs - Math.max(0, now() - start);
      if (remaining > Math.min(leaseMs / 2, estimate / 2) + 1000) return true;
      metrics.pausedBefore = stage;
      return false;
    },
    record,
    snapshot: (preview = false) => {
      const activeMs = metrics.activeMs + Math.max(0, now() - start);
      if (preview) metrics.previewMs ??= activeMs;
      return { ...metrics, history: { ...metrics.history }, activeMs };
    },
  };
}
