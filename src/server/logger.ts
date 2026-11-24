import type { AppErrorCode } from './errors';

type RequestOperation =
  | 'project.create'
  | 'lesson.generate'
  | 'tutor.chat'
  | 'project.document.save'
  | 'project.preparation.generate'
  | 'account.read'
  | 'speech.narrate'
  | 'speech.collect'
  | 'media.upload'
  | 'media.download'
  | 'auth.login'
  | 'auth.register'
  | 'auth.logout';
type LogEntry =
  | { event: 'request.failed'; operation: RequestOperation; code: AppErrorCode }
  | { event: 'worker.ready'; lanes: readonly WorkerLaneSummary[] }
  | { event: 'worker.unavailable'; lane: string }
  | { event: 'worker.start_failed' };
interface WorkerLaneSummary {
  name: string;
  slots: number;
  types: readonly string[];
}

export type { RequestOperation };

/** Only these fields are serialized. Errors, request bodies and headers never enter the record. */
export function logEvent(entry: LogEntry) {
  const level =
    entry.event === 'worker.ready'
      ? 'info'
      : entry.event === 'worker.unavailable'
        ? 'warn'
        : 'error';
  const record = { time: new Date().toISOString(), level, event: entry.event };
  const fields =
    entry.event === 'request.failed'
      ? { operation: entry.operation, code: entry.code }
      : entry.event === 'worker.ready'
        ? { lanes: entry.lanes.map(({ name, slots, types }) => ({ name, slots, types })) }
        : entry.event === 'worker.unavailable'
          ? { lane: entry.lane }
          : {};
  const write = { info: console.info, warn: console.warn, error: console.error }[level];
  write(JSON.stringify({ ...record, ...fields }));
}
