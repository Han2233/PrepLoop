import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { loadRoleConfig } from '../content/load-role-config';
import { skillObservations, users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { createProject } from './projects';
import { saveProjectDocument } from './project-documents';
import { projectSkillMap } from './skill-map';

databaseTest(
  'maps both role catalogs without a checklist and keeps preparation evidence pinned to its owner and document version',
  async ({ db }) => {
    const [owner, visitor] = await db
      .insert(users)
      .values(
        ['map', 'visitor'].map((name) => ({ displayName: name, email: name + '@example.test' })),
      )
      .returning({ ownerId: users.id });
    const ctx = { db, ...owner! },
      other = { db, ...visitor! };
    const skillId = 'backend.database.transactions';
    const { id: projectId } = await createProject(ctx, randomUUID(), {
      title: '后端练习',
      roleId: 'backend',
    });
    const { id: second } = await createProject(ctx, randomUUID(), {
      title: '另一个项目',
      roleId: 'backend',
    });
    const { id: ai } = await createProject(other, randomUUID(), {
      title: 'AI 练习',
      roleId: 'ai_app',
    });
    for (const [context, id, roleId] of [
      [ctx, projectId, 'backend'],
      [other, ai, 'ai_app'],
    ] as const) {
      const model = await loadRoleConfig(roleId);
      const map = await projectSkillMap(context, id);
      expect(map?.areas.map((a) => [a.title, a.topics.map((t) => t.id)])).toEqual(
        model.skills.map((a) => [
          a.title,
          a.topics.filter((t) => !t.deprecated).map((t) => t.skillId),
        ]),
      );
      expect(map?.areas.flatMap((a) => a.topics).every((t) => t.status === 'unverified')).toBe(
        true,
      );
    }
    expect(await projectSkillMap(other, projectId, skillId)).toBeNull();
    expect(await projectSkillMap(other, ai, skillId)).toBeNull();
    const original = randomUUID(),
      quote = '两步写入';
    await saveProjectDocument(ctx, projectId, 'resume', original, {
      mode: 'text',
      text: '我做了' + quote + '。',
    });
    await saveProjectDocument(ctx, projectId, 'resume', randomUUID(), {
      mode: 'text',
      text: '修改后的资料。',
    });
    await db.insert(skillObservations).values({
      ownerId: ctx.ownerId,
      projectId,
      skillId,
      kind: 'resume_claim',
      sourceType: 'project_document',
      sourceId: original,
      summary: quote,
    });
    expect((await projectSkillMap(ctx, projectId, skillId))?.selected).toMatchObject({
      status: 'unverified',
      source: '简历',
      summary: quote,
      link: {
        label: '查看简历 V1',
        href:
          '/projects/' +
          projectId +
          '/documents/resume?version=' +
          original +
          '&start=3&end=7#source-excerpt',
      },
    });
    expect((await projectSkillMap(ctx, second, skillId))?.selected).toMatchObject({
      source: '岗位知识点',
      link: null,
      criteria: expect.arrayContaining([expect.any(String)]),
    });
  },
);
