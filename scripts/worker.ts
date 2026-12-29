import { loadEnvConfig } from '@next/env';
import { getDb } from '../src/server/db/client';
import { jobs } from '../src/server/db/schema';
import {
  planWorkerLanes,
  registerJobHandlers,
  runWorker,
  type WorkerLane,
} from '../src/server/jobs/worker';
import { logEvent } from '../src/server/logger';
import { createPreviewHandler, previewJobType } from '../src/server/services/interview-preview';
import { createInterviewHandler } from '../src/server/services/interview-job';
import { interviewJobType } from '../src/server/services/interviews';
import { growthJobType, createPracticeGrowthHandler } from '../src/server/services/practice-growth';
import { prepJobType } from '../src/server/services/prep-checklists';
import { createPrepHandler } from '../src/server/services/prepare-checklist-job';
import {
  createReviewAdvanceHandler,
  reviewAdvanceType,
} from '../src/server/services/review-advance';
import { createV2ReviewHandler } from '../src/server/services/review-job';
import { workerLanes } from '../src/server/services/job-lanes';
import { actionPlanJobType, createActionPlanHandler } from '../src/server/services/action-plans';
import { reviewJobType } from '../src/server/services/reviews';

import { createTranscriptionHandler } from '../src/server/services/transcription-job';
import { transcriptionJobType } from '../src/server/services/recordings';

import { createV2LessonHandler } from '../src/server/services/lesson-job';
import { lessonJobType, lessonPrepJobType } from '../src/server/services/lessons';

import {
  createSupplementHandler,
  supplementJobType,
} from '../src/server/services/fact-supplements';

import {
  createProgressiveIntakeHandler,
  createSectionHandler,
  sectionJobType,
} from '../src/server/services/preparation-sections';
import { intakeJobType } from '../src/server/services/project-intake';
import { createMaterialHandler, materialJobType } from '../src/server/services/personal-materials';

const handlers = registerJobHandlers([
  [materialJobType, createMaterialHandler()],
  [intakeJobType, createProgressiveIntakeHandler()],
  [growthJobType, createPracticeGrowthHandler()],
  [sectionJobType, createSectionHandler()],
  [supplementJobType, createSupplementHandler()],
  [lessonJobType, createV2LessonHandler()],
  [lessonPrepJobType, createV2LessonHandler()],
  [reviewAdvanceType, createReviewAdvanceHandler()],
  [transcriptionJobType, createTranscriptionHandler()],
  [interviewJobType, createInterviewHandler()],
  [previewJobType, createPreviewHandler()],
  [prepJobType, createPrepHandler()],
  [reviewJobType, createV2ReviewHandler()],
  [actionPlanJobType, createActionPlanHandler()],
]);

// Interview steps wait on a person in the page, so lesson generation and reviews never delay them.
const lanes: WorkerLane[] = workerLanes;

async function main() {
  loadEnvConfig(process.cwd());
  const db = getDb();
  const shutdown = new AbortController();
  const stop = () => shutdown.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    await db.select({ id: jobs.id }).from(jobs).limit(0);
    const planned = planWorkerLanes(handlers, lanes);
    logEvent({
      event: 'worker.ready',
      lanes: planned.map(({ name, slots, handlers }) => ({
        name,
        slots,
        types: [...handlers.keys()],
      })),
    });
    await runWorker(db, handlers, shutdown.signal, lanes);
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
