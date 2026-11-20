import { loadEnvConfig } from '@next/env';
import { getDb } from '../src/server/db/client';
import { jobs } from '../src/server/db/schema';
import { registerJobHandlers, runWorker } from '../src/server/jobs/worker';
import { logEvent } from '../src/server/logger';
import { prepJobType } from '../src/server/services/prep-checklists';
import { createPrepHandler } from '../src/server/services/prepare-checklist-job';

import { createInterviewHandler } from '../src/server/services/interview-job';
import { interviewJobType } from '../src/server/services/interviews';

const handlers = registerJobHandlers([
  [interviewJobType, createInterviewHandler()],
  [prepJobType, createPrepHandler()],
  // TODO(M3-02): Register the review handler when its pipeline and persistence are available.
]);

async function main() {
  loadEnvConfig(process.cwd());
  const db = getDb();
  const shutdown = new AbortController();
  const stop = () => shutdown.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    await db.select({ id: jobs.id }).from(jobs).limit(0);
    logEvent({ event: 'worker.ready', registeredTypes: [...handlers.keys()] });
    await runWorker(db, handlers, shutdown.signal);
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    await db.$client.end();
  }
}

main().catch(() => {
  logEvent({ event: 'worker.start_failed' });
  process.exitCode = 1;
});
