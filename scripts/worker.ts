import { loadEnvConfig } from '@next/env';
import { getDb } from '../src/server/db/client';
import { jobs } from '../src/server/db/schema';
import { registerJobHandlers, runWorker } from '../src/server/jobs/worker';

const handlers = registerJobHandlers([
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
    console.info(
      'Job worker ready. Registered types: ' + (Array.from(handlers.keys()).join(', ') || '(none)'),
    );
    await runWorker(db, handlers, shutdown.signal);
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    await db.$client.end();
  }
}

main().catch(() => {
  console.error('Job worker could not start. Check the database configuration and migrations.');
  process.exitCode = 1;
});
