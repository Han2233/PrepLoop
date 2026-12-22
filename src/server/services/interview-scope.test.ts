import { randomUUID } from 'node:crypto';
import { expect, vi } from 'vitest';
import { FakeLLM } from '../ai/fake';
import { createModelAdapter } from '../ai/model';
import { readInterview } from '../db/repositories/interviews';
import { writeInterviewSettings } from '../db/repositories/users';
import { users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { registerJobHandlers, runNextJob } from '../jobs/worker';
import { createInterviewHandler } from './interview-job';
import { interviewJobType, startInterview, submitInterviewAnswer } from './interviews';
import { saveProjectDocument } from './project-documents';
import { beginIntake, createIntakeHandler, intakeJobType } from './project-intake';
import { createPrepHandler } from './prepare-checklist-job';
import { prepJobType } from './prep-checklists';

// Exercise the entire path from two independent planner drafts to all 12 displayed questions.
// Fixtures are synthetic. This verifies scheduling, input isolation and publication, not LLM quality.
databaseTest(
  'a candidate changes JD, finishes two six-question sessions and never draws from a mismatched bank',
  async ({ db }) => {
    const [user] = await db
      .insert(users)
      .values({ email: 'switch@example.test', displayName: 'test' })
      .returning();
    const ctx = { db, ownerId: user!.id },
      projectId = randomUUID(),
      resumeId = randomUUID();
    const resume = '我在校园活动中负责志愿者签到，曾用过数据库。';
    const store = ['规划活动', '跟进商家', '受理退款', '商品上架', '分析流量', '核实转化'];
    const inventory = [
      '核对指标口径',
      '复核数据差异',
      '跟踪用户留存',
      '设置异常预警',
      '设计实验',
      '排除异常记录',
    ];
    const drafts = [
      { roleName: '电商运营', duties: store },
      { roleName: '数据分析师', duties: inventory },
    ];
    const llm = new FakeLLM({
      'planner.intake': drafts.map(({ roleName, duties }) => ({
        content: JSON.stringify({
          roleName,
          title: roleName,
          summary: '按职责练习',
          resumeExcerpt: null,
          jdExcerpt: null,
          areas: [0, 2, 4].map((i) => ({
            title: duties[i],
            topics: duties.slice(i, i + 2).map((title) => ({
              title,
              exercise: '假设要' + title + '，你会先确认什么？',
              criteria: ['明确要核实的信息', '说明先后顺序和依据'],
            })),
          })),
        }),
      })),
      'planner.match': drafts.map(() => ({
        content: JSON.stringify({ bank: 'backend', matches: [] }),
      })),
    });
    const transport = vi.spyOn(llm, 'complete');
    const generate = createModelAdapter(llm, 'offline').generateStructured;
    const handlers = registerJobHandlers([
      [intakeJobType, createIntakeHandler(generate)],
      [prepJobType, createPrepHandler(generate)],
      [interviewJobType, createInterviewHandler(generate)],
    ]);
    const step = async () => expect(await runNextJob(db, 'scope', handlers)).toBe(true);
    await writeInterviewSettings(ctx, { mainQuestionCount: 6, maxFollowUps: 0 });
    await beginIntake(ctx, projectId, { goal: '准备应聘' });
    await saveProjectDocument(ctx, projectId, 'resume', resumeId, { mode: 'text', text: resume });
    const completed = [];
    for (const { roleName, duties } of drafts) {
      const jdId = randomUUID(),
        jd = [roleName, ...duties].join('，');
      await saveProjectDocument(ctx, projectId, 'job_description', jdId, {
        mode: 'text',
        text: jd,
      });
      // Only the latest pair may reach the planner even if earlier jobs were still queued.
      if (!completed.length) {
        await step();
        await step();
      }
      await step();
      await step();
      const id = randomUUID();
      await startInterview(ctx, projectId, id);
      const session = async () => (await readInterview(ctx, projectId, id))!;
      const { state } = await session();
      expect(state.plan.map((t) => t.focus).sort()).toEqual([...duties].sort());
      for (let i = 0; i < 6; i++) {
        await step();
        const row = await session();
        expect(row).toMatchObject({ status: 'awaiting_answer', resumeId, jdId });
        const turn = row.state.turns[i]!;
        expect(turn.question).toContain(state.plan[i]!.focus);
        expect(turn.question).not.toMatch(/数据库|缓存|后端|你曾|你做过/);
        const message = transport.mock.calls.at(-1)![0].messages.at(-1)!.content;
        expect(JSON.parse(String(message))).toMatchObject({
          roleName,
          documents: { resume, job_description: jd },
          templates: [],
          practice: { routeExercise: state.plan[i]!.practice!.routeExercise },
        });
        await submitInterviewAnswer(ctx, projectId, id, i + 1, '先确认本次的目标和条件。');
        await step();
      }
      expect((await session()).status).toBe('completed');
      completed.push({ id, state: (await session()).state });
    }
    expect(transport.mock.calls.filter(([call]) => call.purpose === 'planner.intake')).toHaveLength(
      2,
    );
    expect(
      transport.mock.calls.filter(([call]) => call.purpose === 'interview.question'),
    ).toHaveLength(12);
    const first = completed[0]!;
    expect((await readInterview(ctx, projectId, first.id))!.state).toEqual(first.state);
  },
);
