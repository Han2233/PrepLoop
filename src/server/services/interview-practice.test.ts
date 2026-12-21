import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect } from 'vitest';
import { FakeLLM } from '../ai/fake';
import { createModelAdapter } from '../ai/model';
import { loadRoleConfig } from '../content/load-role-config';
import { readProject } from '../db/repositories/projects';
import { personalMaterialItems, personalMaterials, users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { planInterviewTopics } from '../domain/interview-plan';
import { registerJobHandlers, runNextJob } from '../jobs/worker';
import { chooseInterviewPracticeTopic, prepareInterviewPractice } from './interview-practice';
import { saveProjectDocument } from './project-documents';
import { projectForVersion } from './project-role';
import { addMaterialTopic } from './personal-materials';
import { beginIntake, createIntakeHandler, intakeJobType } from './project-intake';

databaseTest(
  'scopes all six route topics and active personal topics even when the wrong bank is matched',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ email: 'route-only@example.test', displayName: 'Route Scope' })
      .returning();
    const ctx = { db, ownerId: owner!.id };
    const projectId = randomUUID();
    const names = ['核对报价', '跟进交付', '主持验收', '处理投诉', '澄清职责', '协调资源'];
    const duties = new Map([
      ['跟进交付', '确保交付'],
      ['主持验收', '确保交付'],
      ['澄清职责', '协调跨团队分工'],
      ['协调资源', '协调跨团队分工'],
    ]);
    const draft = {
      title: '采购专员',
      roleName: '采购专员',
      resumeExcerpt: null,
      jdExcerpt: null,
      summary: '先核对报价。',
      areas: [names.slice(0, 2), names.slice(2, 4), names.slice(4)].map((group) => ({
        title: group[0],
        topics: group.map((title) => ({
          title,
          duty: duties.get(title) ?? title,
          exercise: '解释怎样' + title,
          criteria: ['给出处理步骤', '说明选择依据'],
        })),
      })),
    };
    const llm = new FakeLLM({
      'planner.intake': [{ content: JSON.stringify(draft) }],
      'planner.match': [{ content: JSON.stringify({ bank: 'backend', matches: [] }) }],
    });
    await beginIntake(ctx, projectId, { goal: draft.roleName });
    await runNextJob(
      db,
      'route',
      registerJobHandlers([
        [intakeJobType, createIntakeHandler(createModelAdapter(llm, 'fake').generateStructured)],
      ]),
    );
    const project = async () => (await readProject(ctx, projectId))!;
    const selection = () => project().then((row) => prepareInterviewPractice(ctx, row));
    const plan = ({ role, checklist, routeAreas }: Awaited<ReturnType<typeof selection>>) =>
      planInterviewTopics(role, checklist, 10, 0, { routeAreas });
    const initial = await selection();
    expect(initial.eligibleCount).toBe(6);
    expect(initial.checklist.find((topic) => topic.skillTitle === '跟进交付')?.duty).toBe(
      '确保交付',
    );
    for (let seed = 0; seed < 6; seed++) {
      const shortPlan = planInterviewTopics(initial.role, initial.checklist, 6, seed, {
        routeAreas: initial.routeAreas,
      }).slice(0, 4);
      expect(new Set(shortPlan.map(({ focus }) => duties.get(focus) ?? focus)).size).toBe(4);
    }
    expect(
      plan(initial)
        .map((topic) => topic.focus)
        .sort(),
    ).toEqual([...names].sort());
    for (const count of [3, 6, 10]) {
      const actual = planInterviewTopics(initial.role, initial.checklist, count, 21, {
        routeAreas: initial.routeAreas,
      });
      expect(new Set(actual.map((t) => t.focus)).size).toBe(Math.min(count, 6));
    }
    const bank = await loadRoleConfig('backend');
    expect(() => chooseInterviewPracticeTopic(initial, bank.skills[0]!.topics[0]!.skillId)).toThrow(
      expect.objectContaining({ code: 'not_found' }),
    );

    const focus = '如何核对供应方的交付时间？';
    const [material] = await db
      .insert(personalMaterials)
      .values({
        ownerId: owner!.id,
        title: focus,
        body: focus,
        digest: 'scope-test-material',
        readyAt: new Date(0),
      })
      .returning();
    const [item] = await db
      .insert(personalMaterialItems)
      .values({
        ownerId: owner!.id,
        materialId: material!.id,
        focus,
        family: '交付',
        keywords: [],
        quote: focus,
        kind: 'question',
        offset: 0,
      })
      .returning();
    await addMaterialTopic(ctx, projectId, item!.id);
    const withPersonal = await selection();
    expect(withPersonal.eligibleCount).toBe(7);
    const selected = plan(withPersonal).find((topic) => topic.focus === focus);
    expect(selected?.skillIds).toEqual([]);
    const personalSkillId = selected?.practice?.personalSkillId;
    expect(personalSkillId).toBeTruthy();
    await db
      .update(personalMaterials)
      .set({ enabled: false })
      .where(eq(personalMaterials.id, material!.id));
    const withoutPersonal = await selection();
    expect(withoutPersonal.eligibleCount).toBe(6);
    expect(() => chooseInterviewPracticeTopic(withoutPersonal, personalSkillId!)).toThrow(
      expect.objectContaining({ code: 'not_found' }),
    );
    await db
      .update(personalMaterials)
      .set({ enabled: true })
      .where(eq(personalMaterials.id, material!.id));
    const refresh = async (roleName: string) => {
      await saveProjectDocument(ctx, projectId, 'job_description', randomUUID(), {
        mode: 'text',
        text: roleName,
      });
      const generate = createModelAdapter(new FakeLLM(), 'offline').generateStructured;
      await runNextJob(
        db,
        'refresh',
        registerJobHandlers([[intakeJobType, createIntakeHandler(generate)]]),
      );
    };
    await refresh('采购专员，检查到货情况');
    const prior = await project();
    expect(prior.materialTopics).toHaveLength(1);
    await refresh('门店主管，安排员工轮班');
    expect((await project()).materialTopics).toHaveLength(0);
    expect(
      (await projectForVersion(ctx, projectId, prior.roleConfigVersion)).materialTopics,
    ).toEqual(prior.materialTopics);
  },
);
