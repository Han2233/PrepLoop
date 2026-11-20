import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect } from 'vitest';
import { z } from 'zod';
import { generateStructured } from '../../ai';
import { llmCalls, users } from '../schema';
import { databaseTest } from '../testing/database-test';
import { ownerCallTotals } from './llm-calls';

databaseTest(
  'normal application calls keep their trusted owner and cost totals are isolated by owner and time',
  async ({ db }) => {
    const [first, second] = await db
      .insert(users)
      .values([
        { email: 'first@example.test', displayName: 'First' },
        { email: 'second@example.test', displayName: 'Second' },
      ])
      .returning({ id: users.id });
    const owner = { db, ownerId: first!.id };
    const other = { db, ownerId: second!.id };
    const input = {
      purpose: 'review.generate' as const,
      prompt: { id: 'unit', version: '1', template: 'Respond with the example.' },
      schema: z.object({ ownerId: z.string() }),
      example: { ownerId: other.ownerId },
      messages: [{ role: 'user' as const, content: 'test' }],
    };
    const related = { type: 'review', id: randomUUID() };
    await generateStructured({ ...input, ctx: { ...owner, related } });
    await generateStructured({ ...input, ctx: other });
    const [row] = await db.select().from(llmCalls).where(eq(llmCalls.ownerId, owner.ownerId));
    expect(row).toMatchObject({
      ownerId: owner.ownerId,
      evalRunId: null,
      provider: 'fake',
      status: 'succeeded',
      relatedType: 'review',
      relatedId: related.id,
      costUsd: 0,
      attempt: 1,
      params: { thinking: 'enabled' },
    });
    const start = row!.calledAt;
    const end = new Date(start.getTime() + 60_000);
    expect(await ownerCallTotals(owner, start, end)).toEqual({
      calls: 1,
      knownCostUsd: 0,
      unknownCostCalls: 0,
    });
    expect(await ownerCallTotals(owner, new Date(0), start)).toEqual({
      calls: 0,
      knownCostUsd: 0,
      unknownCostCalls: 0,
    });
    const record = { ...row!, id: randomUUID(), invocationId: randomUUID() };
    await expect(db.insert(llmCalls).values({ ...record, ownerId: null })).rejects.toMatchObject({
      cause: { code: '23514' },
    });
    await expect(
      db.insert(llmCalls).values({ ...record, evalRunId: 'local-run' }),
    ).rejects.toMatchObject({ cause: { code: '23514' } });
    await db.insert(llmCalls).values({ ...record, ownerId: null, evalRunId: 'local-run' });
    await db.insert(llmCalls).values([
      {
        ...record,
        id: randomUUID(),
        invocationId: randomUUID(),
        provider: 'deepseek',
        costUsd: 0.000000003,
      },
      {
        ...record,
        id: randomUUID(),
        invocationId: randomUUID(),
        provider: 'deepseek',
        costUsd: null,
      },
    ]);
    expect(await ownerCallTotals(owner, start, end)).toEqual({
      calls: 3,
      knownCostUsd: 0.000000003,
      unknownCostCalls: 1,
    });
    expect((await ownerCallTotals(other, new Date(0), end)).calls).toBe(1);
  },
);
