import { eq, sql } from 'drizzle-orm';
import { expect } from 'vitest';
import { users } from '../schema';
import { databaseTest } from '../testing/database-test';
import { findOwnerProfile } from './users';

const owner = {
  id: '2c3ea954-239c-4715-a330-e06358747df1',
  email: 'owner@example.test',
  displayName: 'Owner',
};

databaseTest('only returns the profile belonging to the given owner', async ({ db }) => {
  await db.insert(users).values({ email: 'other@example.test', displayName: 'Other' });
  expect(await findOwnerProfile(db, owner.id)).toBeUndefined();

  await db.insert(users).values(owner);
  expect(await findOwnerProfile(db, owner.id)).toEqual({ ...owner, role: 'member' });
});

databaseTest('a fresh database supplies account IDs, roles and timestamps', async ({ db }) => {
  expect(await db.select().from(users)).toEqual([]);
  const { email, displayName } = owner;
  const [created] = await db.insert(users).values({ email, displayName }).returning();
  expect(created).toEqual({
    id: expect.stringMatching(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    ),
    email,
    emailVerified: false,
    image: null,
    displayName,
    role: 'member',
    createdAt: expect.any(Date),
    updatedAt: expect.any(Date),
  });
});

databaseTest('enforces unique email addresses and valid account roles', async ({ db }) => {
  await db.insert(users).values({ ...owner, role: 'admin' });
  await expect(
    db.insert(users).values({ email: owner.email, displayName: 'Duplicate' }),
  ).rejects.toMatchObject({ cause: { code: '23505' } });
  await expect(
    db.execute(sql`update ${users} set role = 'unknown' where id = ${owner.id}`),
  ).rejects.toMatchObject({ cause: { code: '22P02' } });
});

databaseTest(
  'updating a profile preserves its creation time and refreshes its update time',
  async ({ db }) => {
    const initialTime = new Date('2020-01-01T00:00:00.000Z');
    await db.insert(users).values({ ...owner, createdAt: initialTime, updatedAt: initialTime });

    const [updated] = await db
      .update(users)
      .set({ displayName: 'Renamed' })
      .where(eq(users.id, owner.id))
      .returning();
    expect(updated?.createdAt).toEqual(initialTime);
    expect(updated?.updatedAt.getTime()).toBeGreaterThan(initialTime.getTime());
  },
);
