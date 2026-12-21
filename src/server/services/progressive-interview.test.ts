import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { expect } from 'vitest';
import { projectPlanVersion } from '../../lib/config-version';
import { loadRoleConfig } from '../content/load-role-config';
import { readInterview } from '../db/repositories/interviews';
import { jobs, projects, users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import {
  interviewCapacity,
  interviewJobType,
  revealInterviewHint,
  startInterview,
  submitInterviewAnswer,
} from './interviews';
import { bankSnapshot, projectCurriculum } from './project-role';

databaseTest(
  'opens a published exercise immediately and pins the current scope of a simulation',
  async ({ db }) => {
    const [owner, stranger] = await db
      .insert(users)
      .values([
        { email: 'sections@example.test', displayName: 'Sections' },
        { email: 'other@example.test', displayName: 'Other' },
      ])
      .returning();
    const ctx = { db, ownerId: owner!.id };
    const projectId = randomUUID();
    const version = projectPlanVersion(projectId);
    const id = randomUUID();
    const bank = await loadRoleConfig('backend');
    const call = { invocationId: randomUUID(), attempt: 1, promptRef: 'planner.outline@1#test' };
    const saved = {
      title: '核对申请',
      exercise: '假设申请表缺少生效日期，你会先向谁核对？',
      criteria: ['说明资料来源', '说明核对步骤'],
      duty: '审核申请',
      catalogSkill: null,
      readyCall: call,
    };
    const snapshot = {
      bank: bankSnapshot(bank),
      model: 'fake',
      promptRef: call.promptRef,
      plan: {
        title: '审核专员面试准备',
        roleName: '审核专员',
        bank: bank.roleId,
        summary: '先练申请审核。',
        resumeExcerpt: null,
        jdExcerpt: null,
        areas: [
          { title: '受理', topics: [] as (typeof saved)[] },
          { title: '留档', topics: [] as (typeof saved)[] },
        ],
      },
    };
    await db.insert(projects).values({
      id: projectId,
      ownerId: owner!.id,
      title: snapshot.plan.title,
      roleId: bank.roleId,
      roleConfigVersion: version,
      intakeGoal: '审核专员面试',
      intakeSnapshot: snapshot,
    });
    expect(await interviewCapacity(ctx, projectId)).toBe(0);
    await expect(startInterview(ctx, projectId, id)).rejects.toMatchObject({ code: 'conflict' });
    const firstArea = snapshot.plan.areas[0]!;
    firstArea.topics.push(saved);
    const publish = () =>
      db.update(projects).set({ intakeSnapshot: snapshot }).where(eq(projects.id, projectId));
    await publish();
    const skillId = projectCurriculum(snapshot.plan, bank, projectId).areas[0]!.topics[0]!.skillId;
    const foreign = { db, ownerId: stranger!.id };
    await expect(startInterview(foreign, projectId, id, { skillId })).rejects.toMatchObject({
      code: 'project_not_found',
    });
    await startInterview(ctx, projectId, id, { quick: true });
    await startInterview(ctx, projectId, id, { skillId });
    const opened = await readInterview(ctx, projectId, id);
    expect(opened?.status).toBe('awaiting_answer');
    expect(opened?.state.turns).toMatchObject([{ question: saved.exercise, call }]);
    const steps = () =>
      db
        .select()
        .from(jobs)
        .where(and(eq(jobs.ownerId, ctx.ownerId), eq(jobs.type, interviewJobType)));
    expect(await steps()).toHaveLength(0);

    const mock = randomUUID();
    await startInterview(ctx, projectId, mock);
    expect((await readInterview(ctx, projectId, mock))?.status).toBe('asking');
    snapshot.plan.areas[1]!.topics.push({
      ...saved,
      title: '留档材料',
      exercise: '哪些凭据应随已生效申请留档？',
    });
    await publish();
    expect(await interviewCapacity(ctx, projectId)).toBe(2);
    expect((await readInterview(ctx, projectId, mock))?.state.plan).toHaveLength(1);
    expect((await readInterview(ctx, projectId, id))?.state.plan).toHaveLength(1);

    await revealInterviewHint(ctx, projectId, id, 1, 1);
    await submitInterviewAnswer(ctx, projectId, id, 1, '我会先请提交者确认申请表上的日期。');
    expect((await readInterview(ctx, projectId, id))?.status).toBe('completed');
    const repeat = randomUUID();
    await startInterview(ctx, projectId, repeat, { skillId });
    const replayed = await readInterview(ctx, projectId, repeat);
    expect(replayed?.status).toBe('asking');
    expect(replayed?.state.plan[0]?.practice?.recentQuestions).toContain(saved.exercise);
    expect(await steps()).toHaveLength(2);

    const fresh = randomUUID();
    const freshSkill = projectCurriculum(snapshot.plan, bank, projectId).areas[1]!.topics[0]!
      .skillId;
    await startInterview(ctx, projectId, fresh, { skillId: freshSkill });
    const latest = await readInterview(ctx, projectId, fresh);
    expect(latest?.state.turns[0]?.question).toBe(snapshot.plan.areas[1]!.topics[0]!.exercise);
    await submitInterviewAnswer(ctx, projectId, fresh, 1, '我会留申请表和同意记录。');
    const revisit = randomUUID();
    await startInterview(ctx, projectId, revisit, { skillId: freshSkill });
    expect((await readInterview(ctx, projectId, revisit))?.status).toBe('asking');
    expect(await steps()).toHaveLength(3);
  },
);
