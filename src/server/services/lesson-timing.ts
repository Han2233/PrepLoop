import { z } from 'zod';
import type { CallContext } from '../ai/call-record';

const duration = z.int().nonnegative().default(0);
const saved = z.object({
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
  return {
    record,
    snapshot: (preview = false) => {
      const activeMs = metrics.activeMs + Math.max(0, now() - start);
      if (preview) metrics.previewMs ??= activeMs;
      return { ...metrics, activeMs };
    },
  };
}
