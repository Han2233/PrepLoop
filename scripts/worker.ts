import { loadEnvConfig } from '@next/env';
import { getDb } from '../src/server/db/client';
import { jobs } from '../src/server/db/schema';
import { registerJobHandlers, runWorker } from '../src/server/jobs/worker';
import { logEvent } from '../src/server/logger';
import { createInterviewHandler } from '../src/server/services/interview-job';
import { interviewJobType } from '../src/server/services/interviews';
import { prepJobType } from '../src/server/services/prep-checklists';
import { createPrepHandler } from '../src/server/services/prepare-checklist-job';
import { createReviewHandler } from '../src/server/services/review-job';
import { reviewJobType } from '../src/server/services/reviews';

import { createTranscriptionHandler } from '../src/server/services/transcription-job';
import { transcriptionJobType } from '../src/server/services/recordings';

import { createLessonHandler } from '../src/server/services/lesson-job';
import { lessonJobType } from '../src/server/services/lessons';

import {
  createSupplementHandler,
  supplementJobType,
} from '../src/server/services/fact-supplements';

import { createIntakeHandler, intakeJobType } from '../src/server/services/project-intake';
import { createMaterialHandler, materialJobType } from '../src/server/services/personal-materials';

const handlers = registerJobHandlers([
  [materialJobType, createMaterialHandler()],
  [intakeJobType, createIntakeHandler()],
  [supplementJobType, createSupplementHandler()],
  [lessonJobType, createLessonHandler()],
  [transcriptionJobType, createTranscriptionHandler()],
  [interviewJobType, createInterviewHandler()],
  [prepJobType, createPrepHandler()],
  [reviewJobType, createReviewHandler()],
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
