import { randomBytes, randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { accounts, sessions, users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { createAuth } from './create-auth';
import { seedDevelopmentAccount } from './seed-development-account';

databaseTest(
  'seeding is repeatable and closing registration preserves password login',
  { timeout: 15000 },
  async ({ db }) => {
    const settings = {
      baseURL: 'http://localhost:3000',
      secret: randomBytes(32).toString('hex'),
      allowSignUp: true,
    };
    const body = { name: 'Developer', email: 'developer@example.test', password: randomUUID() };
    expect(await seedDevelopmentAccount(db, settings, body)).toBe(true);
    expect(await seedDevelopmentAccount(db, settings, { ...body, password: randomUUID() })).toBe(
      true,
    );

    expect(await db.select({ id: users.id }).from(users)).toHaveLength(1);
    const hashes = await db.select({ hash: accounts.passwordHash }).from(accounts);
    expect(hashes).toHaveLength(1);
    expect(hashes[0]?.hash).toBeTruthy();
    expect(hashes[0]?.hash).not.toBe(body.password);
    expect(await db.select().from(sessions)).toHaveLength(0);

    const closed = createAuth(db, { ...settings, allowSignUp: false });
    await expect(
      closed.api.signUpEmail({ body: { ...body, email: 'new@example.test' } }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(closed.api.signInEmail({ body })).resolves.toMatchObject({
      user: { email: body.email },
    });
  },
);

databaseTest(
  'a profile from before password registration keeps its owner and credentials',
  async ({ db }) => {
    const email = 'existing@example.test';
    const [existing] = await db
      .insert(users)
      .values({ email, displayName: 'Existing' })
      .returning();
    const settings = {
      baseURL: 'http://localhost:3000',
      secret: randomBytes(32).toString('hex'),
      allowSignUp: true,
    };
    const body = { email, password: randomUUID(), name: 'New signup' };
    await expect(createAuth(db, settings).api.signUpEmail({ body })).rejects.toMatchObject({
      statusCode: 422,
    });
    expect(await seedDevelopmentAccount(db, settings, body)).toBe(false);
    expect(await db.select().from(users)).toEqual([existing]);
    expect(await db.select().from(accounts)).toHaveLength(0);
    expect(await db.select().from(sessions)).toHaveLength(0);
  },
);
