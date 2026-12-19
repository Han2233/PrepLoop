import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect } from 'vitest';
import { loadRoleConfig } from '../content/load-role-config';
import { projects, skillObservations, users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { readInterview } from '../db/repositories/interviews';
import { startInterview } from './interviews';
import { createProject } from './projects';
import { bankSnapshot } from './project-role';
import { saveProjectDocument } from './project-documents';
import { projectSkillMap, skillFollowUp, skillStates } from './skill-map';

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

databaseTest("reports each route skill status from the owner's own records", async ({ db }) => {
  const [owner, visitor] = await db
    .insert(users)
    .values(
      ['route', 'other'].map((name) => ({ displayName: name, email: name + '@example.test' })),
    )
    .returning({ ownerId: users.id });
  const ctx = { db, ...owner! },
    other = { db, ...visitor! };
  const { id: projectId } = await createProject(ctx, randomUUID(), {
    title: '路线',
    roleId: 'backend',
  });
  const studied = 'backend.database.transactions',
    untouched = 'backend.cache.invalidation';
  await db.insert(skillObservations).values({
    ownerId: ctx.ownerId,
    projectId,
    skillId: studied,
    kind: 'lesson_completed',
    sourceType: 'lesson',
    sourceId: randomUUID(),
    summary: '完成短课《多步写入》。',
  });
  await db.insert(skillObservations).values({
    ownerId: ctx.ownerId,
    projectId,
    skillId: untouched,
    kind: 'finding',
    sourceType: 'finding',
    sourceId: randomUUID(),
    summary: '没有对应复盘记录。',
    issueType: 'knowledge_gap',
    verdict: 'keep',
    answerEvidence: {
      utteranceId: randomUUID(),
      revisionId: randomUUID(),
      charStart: 0,
      charEnd: 2,
      quote: '旧值',
    },
  });
  expect(await skillFollowUp(ctx, projectId, untouched)).toBeNull();
  expect(await skillFollowUp(ctx, projectId, studied)).toBeNull();
  expect(await skillFollowUp(other, projectId, untouched)).toBeNull();
  const states = await skillStates(ctx, projectId, [studied, untouched]);
  // Without a verified gap first, a finished lesson is the record behind "unverified", not study.
  expect(states.get(studied)).toMatchObject({
    status: 'unverified',
    source: { name: '短课完成记录', at: expect.any(Date) },
  });
  expect(states.get(untouched)?.status).toBe('gap_found');
  expect((await skillStates(other, projectId, [studied])).get(studied)?.status).toBe('unverified');
});

databaseTest('returns the generated route in order beside the role catalog', async ({ db }) => {
  const [owner] = await db
    .insert(users)
    .values({ displayName: 'route map', email: 'route-map@example.test' })
    .returning({ ownerId: users.id });
  const ctx = { db, ...owner! };
  const { id: projectId } = await createProject(ctx, randomUUID(), {
    title: '路线地图',
    roleId: 'backend',
  });
  const bank = await loadRoleConfig('backend');
  const task = (title: string, catalogSkill: string | null) => ({
    title,
    exercise: '说明删除缓存失败后读请求会读到什么，以及怎样补偿。',
    criteria: ['说明旧值会保留到什么时候。', '给出一种补偿方式。'],
    catalogSkill,
  });
  await db
    .update(projects)
    .set({
      intakeGoal: '准备后端实习面试',
      intakeSnapshot: {
        plan: {
          title: '后端实习',
          roleName: '后端开发',
          summary: '先补缓存一致性，再练排查。',
          bank: 'backend',
          resumeExcerpt: null,
          jdExcerpt: null,
          areas: [
            { title: '缓存一致性', topics: [task('删除失败的补偿', 'backend.cache.invalidation')] },
            { title: '线上排查', topics: [task('慢接口排查', null)] },
          ],
        },
        bank: bankSnapshot(bank),
        promptRef: 'planner.intake@sample',
        model: 'fake',
      },
    })
    .where(eq(projects.id, projectId));
  await db.insert(skillObservations).values({
    ownerId: ctx.ownerId,
    projectId,
    skillId: 'backend.cache.invalidation',
    kind: 'lesson_completed',
    sourceType: 'lesson',
    sourceId: randomUUID(),
    summary: '完成短课《删除失败的补偿》。',
  });
  const map = await projectSkillMap(ctx, projectId);
  expect(map?.route).toEqual([
    { title: '缓存一致性', skillIds: ['backend.cache.invalidation'] },
    { title: '线上排查', skillIds: ['backend.practice2.topic1'] },
  ]);
  const topics = map!.areas.flatMap((a) => a.topics);
  // The catalog stays complete, so the page can list the skills outside the route.
  expect(topics.length).toBeGreaterThan(2);
  expect(topics.find((t) => t.id === 'backend.cache.invalidation')).toMatchObject({
    source: '短课完成记录',
    at: expect.any(Date),
  });
  expect(topics.find((t) => t.id === 'backend.practice2.topic1')).toMatchObject({
    title: '慢接口排查',
    at: null,
  });
  // Starting from a mapped skill must keep the learner's exact route, even with a broader catalog title.
  const single = randomUUID();
  await startInterview(ctx, projectId, single, { skillId: 'backend.cache.invalidation' });
  expect((await readInterview(ctx, projectId, single))?.state.plan[0]).toMatchObject({
    focus: '删除失败的补偿',
    practice: { routeExercise: task('删除失败的补偿', null).exercise },
  });
  // Projects planned before goal-first intake have no route.
  const { id: legacy } = await createProject(ctx, randomUUID(), {
    title: '旧项目',
    roleId: 'backend',
  });
  expect((await projectSkillMap(ctx, legacy))?.route).toBeNull();
});
