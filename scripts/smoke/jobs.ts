import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { loadEnvConfig } from '@next/env';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import * as schema from '../../src/server/db/schema';
import { jobs, users } from '../../src/server/db/schema';
import { requireDatabaseUrl } from '../../src/server/env';
import {
  claimNextJob,
  finishJob,
  heartbeat,
  JobLeaseLost,
  saveCheckpoint,
} from '../../src/server/jobs/queue';
import { registerJobHandlers, runNextJob, type JobHandler } from '../../src/server/jobs/worker';
import { enqueueJob, getJobStatus } from '../../src/server/services/jobs';

/** Two independent PostgreSQL sessions are necessary to exercise SKIP LOCKED. */
async function verify(first: Client, second: Client) {
  const dbA = drizzle({ client: first, schema, casing: 'snake_case' });
  const dbB = drizzle({ client: second, schema, casing: 'snake_case' });
  const ownerId = randomUUID();
  const type = 'smoke.' + ownerId;
  const ctxA = { db: dbA, ownerId };
  const ctxB = { db: dbB, ownerId };
  const input = { type, idempotencyKey: 'same', payload: {} };
  await dbA
    .insert(users)
    .values({ id: ownerId, email: ownerId + '@example.test', displayName: 'Queue check' });
  try {
    const [a, b] = await Promise.all([enqueueJob(ctxA, input), enqueueJob(ctxB, input)]);
    assert.equal(a, b);
    const secondId = await enqueueJob(ctxA, { ...input, idempotencyKey: 'second' });
    await dbA
      .update(jobs)
      .set({ runAfter: new Date(0) })
      .where(and(eq(jobs.id, a), eq(jobs.ownerId, ownerId)));

    await dbA.transaction(async (tx) => {
      await tx
        .select({ id: jobs.id })
        .from(jobs)
        .where(and(eq(jobs.id, a), eq(jobs.ownerId, ownerId)))
        .for('update');
      const available = await claimNextJob(dbB, 'B', [type]);
      assert.ok(available);
      assert.equal(available.id, secondId);
      await finishJob(dbB, available, { status: 'succeeded', step: 'done', state: {} });
    });

    const claims = await Promise.all([
      claimNextJob(dbA, 'A', [type]),
      claimNextJob(dbB, 'B', [type]),
    ]);
    const active = claims.filter((claim) => claim !== null);
    assert.equal(active.length, 1);
    const original = active[0]!;
    assert.equal(original.id, a);
    await saveCheckpoint(dbA, original, { step: 'poll', state: { providerTaskId: 'synthetic-1' } });
    // Backdate the heartbeat to exercise takeover within the smoke check.
    await dbA
      .update(jobs)
      .set({ heartbeatAt: new Date(0) })
      .where(and(eq(jobs.id, a), eq(jobs.ownerId, ownerId)));

    const entries: string[] = [];
    const handler: JobHandler = async ({ ctx, job }) => {
      assert.equal(ctx.ownerId, ownerId);
      assert.equal(job.state.providerTaskId, 'synthetic-1');
      entries.push(job.step);
      return { status: 'succeeded', step: 'done', state: job.state };
    };
    const handlers = registerJobHandlers([[type, handler]]);
    const handled = await Promise.all([
      runNextJob(dbA, 'A', handlers),
      runNextJob(dbB, 'B', handlers),
    ]);
    assert.equal(handled.filter(Boolean).length, 1);
    assert.deepEqual(entries, ['poll']);
    assert.equal((await getJobStatus(ctxA, a))?.status, 'succeeded');
    await assert.rejects(heartbeat(dbB, original), JobLeaseLost);
    console.info(
      'PostgreSQL job checks passed: concurrent enqueue, locked-row skip, exclusive claim, checkpoint recovery and stale lease rejection.',
    );
  } finally {
    await dbA.transaction(async (tx) => {
      await tx.delete(jobs).where(eq(jobs.ownerId, ownerId));
      await tx.delete(users).where(eq(users.id, ownerId));
    });
  }
}

async function main() {
  loadEnvConfig(process.cwd());
  const options = { connectionString: requireDatabaseUrl(), statement_timeout: 5000 };
  const first = new Client(options);
  const second = new Client(options);
  try {
    await first.connect();
    await second.connect();
    await verify(first, second);
  } finally {
    await Promise.all([first.end(), second.end()]);
  }
}
main().catch((error) => {
  console.error(
    error instanceof assert.AssertionError
      ? error.message
      : 'PostgreSQL job checks failed. Check the database connection and migrations.',
  );
  process.exitCode = 1;
});
