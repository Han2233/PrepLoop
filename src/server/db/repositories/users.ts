import { eq } from 'drizzle-orm';
import type { Db } from '../client';
import { users } from '../schema';

export async function findOwnerProfile(db: Pick<Db, 'select'>, ownerId: string) {
  const [profile] = await db
    .select({ id: users.id, email: users.email, displayName: users.displayName, role: users.role })
    .from(users)
    .where(eq(users.id, ownerId));
  return profile;
}
