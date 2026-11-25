import { expect } from 'vitest';
import { listProjects } from '../../services/projects';
import { projects, users } from '../schema';
import { databaseTest } from '../testing/database-test';

databaseTest(
  'shows only the signed-in owner’s projects and returns only the list fields',
  async ({ db }) => {
    const [one, two] = await db
      .insert(users)
      .values([
        { email: 'one@example.test', displayName: 'One' },
        { email: 'two@example.test', displayName: 'Two' },
      ])
      .returning({ id: users.id });
    const owner = { db, ownerId: one!.id };
    expect(await listProjects(owner)).toEqual([]);
    const [mine] = await db
      .insert(projects)
      .values([
        {
          ownerId: one!.id,
          title: 'My project',
          roleId: 'backend',
          roleLabel: null,
          roleConfigVersion: 'test',
        },
        { ownerId: two!.id, title: 'Other project', roleId: 'ai_app', roleConfigVersion: 'test' },
      ])
      .returning({ id: projects.id });
    expect(await listProjects(owner)).toEqual([
      {
        id: mine!.id,
        title: 'My project',
        roleId: 'backend',
        roleLabel: null,
        currentResumeId: null,
        currentJdId: null,
        updatedAt: expect.any(Date),
        planning: false,
      },
    ]);
  },
);
