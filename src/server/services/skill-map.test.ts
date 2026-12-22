import { projectPlanVersion } from '../../lib/config-version';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect } from 'vitest';
import { loadRoleConfig } from '../content/load-role-config';
import { interviews, projects, qaItems, skillObservations, users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { readProject } from '../db/repositories/projects';
import { prepareInterviewPractice } from './interview-practice';
import { readInterview } from '../db/repositories/interviews';
import { revealInterviewHint, startInterview, submitInterviewAnswer } from './interviews';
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

databaseTest(
  'tracks distinct core duties and ignores historical hinted-answer evidence',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ email: 'tier@example.test', displayName: 'Tier' })
      .returning({ ownerId: users.id });
    const ctx = { db, ownerId: owner!.ownerId };
    const projectId = randomUUID();
    const skillId = 'open.practice.audit';
    const nextSkill = 'open.practice.report';
    const spec = {
      title: '核对资料',
      duties: ['核对来源', '记录结果'],
      jdQuote: null,
      resumeQuote: null,
      priority: 'core',
      status: 'ready',
      requested: false,
    };
    const snapshot = {
      bank: null,
      model: 'fake',
      promptRef: 'planner.sections@2',
      plan: {
        title: '资料助理练习',
        roleName: '资料助理',
        summary: '核对来源和记录结果。',
        resumeExcerpt: null,
        jdExcerpt: null,
        bank: null,
        areas: [
          {
            title: spec.title,
            topics: [
              {
                title: '核对来源',
                duty: '核对来源',
                criteria: ['对照来源', '记录时间'],
                exercise: '如果交接单没有日期，先找谁确认？',
                catalogSkill: null,
                practiceId: skillId,
                readyCall: {
                  invocationId: randomUUID(),
                  attempt: 1,
                  promptRef: 'planner.sections@2',
                },
              },
              {
                title: '记录结果',
                duty: '记录结果',
                criteria: ['写明结果', '说明时间'],
                exercise: '发现交接时信息不一致，如何记录？',
                catalogSkill: null,
                practiceId: nextSkill,
                readyCall: {
                  invocationId: randomUUID(),
                  attempt: 1,
                  promptRef: 'planner.sections@2',
                },
              },
            ],
          },
          { title: '处理差异', topics: [] },
        ],
      },
      sections: {
        generationId: randomUUID(),
        items: [
          spec,
          { ...spec, title: '处理差异', duties: ['核对来源', '消除差异'], status: 'pending' },
        ],
        audit: 'pending',
        uncertain: [],
      },
    };
    await db.insert(projects).values({
      id: projectId,
      ownerId: ctx.ownerId,
      title: snapshot.plan.title,
      roleId: 'open',
      roleConfigVersion: projectPlanVersion(projectId),
      intakeGoal: snapshot.plan.summary,
      intakeSnapshot: snapshot,
    });
    expect((await projectSkillMap(ctx, projectId))?.duties?.map((d) => d.status)).toEqual([
      'unpracticed',
      'unpracticed',
      'missing',
    ]);
    const recoveryInterview = randomUUID();
    await startInterview(ctx, projectId, recoveryInterview, {
      session: { round: 'professional', minutes: 30 },
    });
    const original = (await readInterview(ctx, projectId, recoveryInterview))!.state;
    const fallback = {
      seq: 1,
      mainIndex: 0,
      followUpIndex: 0,
      parentSeq: null,
      question: '接手这项工作，你会先确认什么？',
      answer: '我会先找同事核对。',
      call: null,
      decision: null,
      basis: null,
      questionTemplateId: null,
      targetCriterionIds: [],
      reviewScope: [],
      recovery: 'invalid_schema' as const,
    };
    const { recovery: _, ...followUp } = fallback;
    await db
      .update(interviews)
      .set({
        state: {
          ...original,
          status: 'completed',
          plan: [{ focus: '核对来源', skillIds: [skillId] }],
          turns: [
            fallback,
            { ...followUp, seq: 2, parentSeq: 1, followUpIndex: 1, question: '你会先找哪位同事？' },
          ],
        },
        status: 'completed',
        endedAt: new Date(),
      })
      .where(eq(interviews.id, recoveryInterview));
    expect((await projectSkillMap(ctx, projectId))?.duties?.[0]?.status).toBe('unpracticed');
    const afterRecovery = await prepareInterviewPractice(ctx, (await readProject(ctx, projectId))!);
    expect(afterRecovery.record.get(skillId)?.sessions ?? 0).toBe(0);
    const guided = randomUUID();
    await startInterview(ctx, projectId, guided, { skillId });
    await revealInterviewHint(ctx, projectId, guided, 1, 1);
    const answer = '我先向提交者核对记录的日期。';
    await submitInterviewAnswer(ctx, projectId, guided, 1, answer);
    const [qa] = await db.select().from(qaItems).where(eq(qaItems.interviewId, guided));
    const utteranceId = qa!.answerUtteranceIds[0]!;
    await db.insert(skillObservations).values({
      ownerId: ctx.ownerId,
      projectId,
      skillId,
      kind: 'answer_evidence',
      sourceType: 'utterance',
      sourceId: utteranceId,
      verdict: 'keep',
      summary: answer,
      answerEvidence: {
        revisionId: qa!.revisionId,
        utteranceId,
        charStart: 0,
        charEnd: answer.length,
        quote: answer,
      },
    });
    const independent = randomUUID();
    await startInterview(ctx, projectId, independent, { skillId: nextSkill });
    await submitInterviewAnswer(
      ctx,
      projectId,
      independent,
      1,
      '我会记下发现时间、冲突内容和经手人。',
    );
    expect((await projectSkillMap(ctx, projectId))?.duties?.map((d) => d.status)).toEqual([
      'unpracticed',
      'needs_evidence',
      'missing',
    ]);
  },
);

databaseTest(
  'a new catalog-linked exercise does not inherit the previous route answer or evidence',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ displayName: 'Owner', email: 'catalog-progress@example.test' })
      .returning({ ownerId: users.id });
    const ctx = { db, ownerId: owner!.ownerId };
    const role = await loadRoleConfig('backend');
    const projectId = randomUUID();
    const oldRoute = randomUUID();
    const newRoute = randomUUID();
    const skillId = 'backend.database.transactions';
    const title = '判断何时回滚';
    const part = {
      title: '事务',
      duties: [title],
      jdQuote: null,
      resumeQuote: null,
      status: 'ready',
      requested: false,
      priority: 'core',
    };
    const snapshot = (revisionId: string, exercise: string) => ({
      bank: bankSnapshot(role),
      model: 'fake',
      promptRef: 'planner.sections@2',
      plan: {
        title: '后台开发',
        roleName: role.name,
        summary: '准备修改批量记账规则',
        resumeExcerpt: null,
        jdExcerpt: null,
        bank: role.roleId,
        revisionId,
        areas: [
          {
            title: part.title,
            topics: [
              {
                title,
                duty: title,
                catalogSkill: skillId,
                practiceId: 'backend.practice.r' + revisionId.replaceAll('-', ''),
                exercise,
                criteria: ['解释回滚的范围', '说明完整性要求'],
                readyCall: {
                  invocationId: randomUUID(),
                  attempt: 1,
                  promptRef: 'planner.sections@2',
                },
              },
            ],
          },
          { title: '其他准备', topics: [] },
        ],
      },
      sections: {
        generationId: revisionId,
        items: [part, { ...part, title: '其他准备', duties: ['核对流水'] }],
        audit: 'ready',
        uncertain: [],
      },
    });
    const first = snapshot(oldRoute, '如果同一笔记账失败，你什么时候回滚？');
    await db.insert(projects).values({
      id: projectId,
      ownerId: ctx.ownerId,
      title: first.plan.title,
      roleId: role.roleId,
      roleConfigVersion: projectPlanVersion(oldRoute),
      intakeGoal: first.plan.summary,
      intakeSnapshot: first,
    });
    const trial = randomUUID();
    await startInterview(ctx, projectId, trial, { skillId });
    const answer = '一边写入失败就整体回滚，这样两侧一致。';
    await submitInterviewAnswer(ctx, projectId, trial, 1, answer);
    const [qa] = await db.select().from(qaItems).where(eq(qaItems.interviewId, trial));
    const utteranceId = qa!.answerUtteranceIds[0]!;
    await db.insert(skillObservations).values({
      ownerId: ctx.ownerId,
      projectId,
      skillId,
      kind: 'answer_evidence',
      sourceType: 'utterance',
      sourceId: utteranceId,
      verdict: 'keep',
      summary: answer,
      answerEvidence: {
        revisionId: qa!.revisionId,
        utteranceId,
        charStart: 0,
        charEnd: answer.length,
        quote: answer,
      },
    });
    expect((await projectSkillMap(ctx, projectId))?.duties?.[0]?.status).toBe('confirmed');
    await db
      .update(projects)
      .set({
        roleConfigVersion: projectPlanVersion(newRoute),
        intakeSnapshot: snapshot(
          newRoute,
          '异步记账已发出确认信号，此时发现库存没更新，你怎么判断要回滚还是冲正？',
        ),
      })
      .where(eq(projects.id, projectId));
    expect((await projectSkillMap(ctx, projectId))?.duties?.[0]?.status).toBe('unpracticed');
    const current = await prepareInterviewPractice(ctx, (await readProject(ctx, projectId))!);
    expect(current.record.get(skillId)).toBeUndefined();
  },
);
