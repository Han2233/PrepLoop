import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { expect, vi } from 'vitest';
import { databaseTest } from '../db/testing/database-test';
import { eq } from 'drizzle-orm';
import { jobs, personalMaterials, projects, users } from '../db/schema';
import { FakeLLM } from '../ai/fake';
import { createModelAdapter } from '../ai/model';
import { runNextJob } from '../jobs/worker';
import { activeInterviewMaterialItems } from '../db/repositories/interview-practice';
import { readProject } from '../db/repositories/projects';
import { readProjectRole, roleForProject } from './project-role';
import { createProject } from './projects';
import {
  activeMaterialFamilies,
  addMaterialTopic,
  prepareFromMaterial,
  createMaterialHandler,
  importMaterial,
  listMaterials,
  materialCandidates,
  materialDetail,
  materialJobType,
  materialSuggestions,
  updateMaterial,
  updateMaterialItem,
} from './personal-materials';
import { readLesson, requestLesson, lessonJobType } from './lessons';
import { createLessonHandler } from './lesson-job';
import { interviewJobType, startInterview } from './interviews';
import { createInterviewHandler } from './interview-job';

databaseTest(
  'one upload organizes quoted sources, separates authors and scopes later use to the owner and chosen project',
  async ({ db }) => {
    const [a, b] = await db
      .insert(users)
      .values(['a', 'b'].map((name) => ({ email: name + '@example.test', displayName: name })))
      .returning();
    const ctx = { db, ownerId: a!.id },
      other = { db, ownerId: b!.id };
    const projectId = randomUUID(),
      second = randomUUID(),
      foreign = randomUUID();
    for (const [account, id] of [
      [ctx, projectId],
      [ctx, second],
      [other, foreign],
    ] as const)
      await createProject(account, id, { title: '测试项目', roleId: 'backend' });
    const q = '收到两条库存记录，如何判断哪条仍有效？',
      repeated = '换个门店，怎样判断两条库存记录中哪条有效？',
      claim = '我猜所有短消息都能直接覆盖旧记录。';
    const raw = [q, repeated, claim].join('\n'),
      family = '判断库存记录的先后';
    const [source, duplicate] = await Promise.all([
      importMaterial(ctx, raw),
      importMaterial(ctx, new File([raw], 'inventory.txt')),
    ]);
    expect(duplicate).toBe(source);
    const output = {
      items: [
        { kind: 'question', focus: q, family, quote: q, keywords: ['库存'] },
        { kind: 'question', focus: repeated, family, quote: repeated, keywords: ['库存'] },
        {
          kind: 'recollection',
          focus: '作者当时给出了什么回答？',
          family: '作者回忆',
          quote: claim,
          keywords: ['库存'],
        },
      ],
    };
    const fake = new FakeLLM({
      'planner.organize_material': [{ content: JSON.stringify(output) }],
    });
    const generate = createModelAdapter(fake, 'fake').generateStructured;
    await runNextJob(
      db,
      randomUUID(),
      new Map([[materialJobType, createMaterialHandler(generate)]]),
    );
    const detail = await materialDetail(ctx, source);
    expect(detail?.items.map((i) => i.quote)).toEqual([q, repeated, claim]);
    for (const row of detail!.items)
      expect(raw.slice(row.offset, row.offset + row.quote.length)).toBe(row.quote);
    expect(await listMaterials(other)).toEqual([]);
    expect(await activeMaterialFamilies(ctx)).toHaveLength(1);
    expect(await activeMaterialFamilies(other)).toEqual([]);
    expect(await materialDetail(other, source)).toBeNull();
    expect(await materialCandidates(ctx, projectId, q)).toHaveLength(1);
    const fromMaterial = randomUUID();
    const chosen = detail!.items[0]!.id;
    await expect(prepareFromMaterial(other, fromMaterial, chosen)).rejects.toThrow('not_found');
    await expect(prepareFromMaterial(ctx, fromMaterial, detail!.items[2]!.id)).rejects.toThrow(
      'not_found',
    );
    await prepareFromMaterial(ctx, fromMaterial, chosen);
    await prepareFromMaterial(ctx, fromMaterial, chosen);
    const prepared = await readProject(ctx, fromMaterial);
    expect(prepared?.intakeGoal).toContain(q);
    expect(prepared?.intakeGoal).not.toContain(claim);
    expect(prepared?.materialTopics).toEqual([{ itemId: chosen, materialId: source, focus: q }]);
    await updateMaterial(ctx, source, true, projectId);
    await expect(prepareFromMaterial(ctx, randomUUID(), chosen)).rejects.toThrow('not_found');
    expect(await materialCandidates(ctx, second, q)).toEqual([]);
    await expect(updateMaterial(other, source, false, null)).rejects.toThrow('not_found');
    await expect(updateMaterial(ctx, source, true, foreign)).rejects.toThrow('not_found');
    const record = detail!.items[0]!,
      answer = detail!.items[2]!;
    await expect(addMaterialTopic(other, foreign, record.id)).rejects.toThrow('not_found');
    await expect(addMaterialTopic(ctx, second, record.id)).rejects.toThrow('not_found');
    await expect(addMaterialTopic(ctx, projectId, answer.id)).rejects.toThrow('not_found');
    await expect(
      updateMaterialItem(other, record.id, { focus: q, kind: 'question', enabled: false }),
    ).rejects.toThrow('not_found');
    await Promise.all([
      addMaterialTopic(ctx, projectId, record.id),
      addMaterialTopic(ctx, projectId, record.id),
    ]);
    expect((await readProject(ctx, projectId))?.materialTopics).toHaveLength(1);
    const savedProject = (await readProject(ctx, projectId))!;
    expect(
      (await roleForProject(savedProject, savedProject.materialTopics)).skills.at(-1)?.topics[0]
        ?.title,
    ).toBe(q);
    expect(
      (await readProjectRole(ctx, projectId)).skills.some((area) => area.areaId === 'personal'),
    ).toBe(false);
    const electiveId = await requestLesson(ctx, projectId, {
      kind: 'skill',
      skillId: (await roleForProject(savedProject, savedProject.materialTopics)).skills.at(-1)!
        .topics[0]!.skillId,
    });
    await runNextJob(db, randomUUID(), new Map([[lessonJobType, createLessonHandler(generate)]]));
    const elective = await readLesson(ctx, projectId, electiveId);
    expect(elective?.content.selectedTopic).toEqual(savedProject.materialTopics[0]);
    expect(elective?.promptRef).toContain('.elective@');
    await updateMaterialItem(ctx, record.id, {
      focus: '需要核对哪些库存时间？',
      kind: 'question',
      enabled: false,
    });
    expect((await materialCandidates(ctx, projectId, q)).map((i) => i.focus)).toEqual([repeated]);
    expect(await materialSuggestions(ctx, projectId, repeated, [repeated])).toEqual([]);
    await updateMaterial(ctx, source, false, null);
    expect(await materialCandidates(ctx, projectId, q)).toEqual([]);
    expect(await materialCandidates(other, foreign, q)).toEqual([]);
  },
);

databaseTest(
  'a course pins private angles after its independent plan and never gives private answers to auditing or interviews',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ email: 'course@example.test', displayName: 'Demo' })
      .returning();
    const ctx = { db, ownerId: owner!.id },
      projectId = randomUUID(),
      interview = randomUUID();
    await createProject(ctx, projectId, { title: '后端', roleId: 'backend' });
    const role = await readProjectRole(ctx, projectId);
    const skill = role.skills[0]!.topics[0]!;
    const question = skill.title + '如何判断哪一步需要再核实？',
      claim = '作者回忆的未经证实的说法。';
    const id = await importMaterial(ctx, question + '\n' + claim);
    const transport = new FakeLLM();
    const calls = vi.spyOn(transport, 'complete');
    const generate = createModelAdapter(transport, 'fake').generateStructured;
    async function work(type: string, handler: ReturnType<typeof createMaterialHandler>) {
      expect(await runNextJob(db, randomUUID(), new Map([[type, handler]]))).toBe(true);
    }
    await work(materialJobType, createMaterialHandler(generate));
    const course = await requestLesson(ctx, projectId, { kind: 'skill', skillId: skill.skillId });
    await updateMaterial(ctx, id, false, null);
    await work(lessonJobType, createLessonHandler(generate));
    const published = await readLesson(ctx, projectId, course);
    expect(published?.content.personalReferences?.[0]?.focus).toBe(question);
    const messages = (purpose: string) =>
      calls.mock.calls
        .filter(([r]) => r.purpose === purpose)
        .map(([r]) => r.messages[0]?.content)
        .join('');
    expect(messages('lesson.plan')).not.toContain(question);
    expect(messages('lesson.audit')).not.toContain(question);
    expect(messages('lesson.generate')).toContain(question);
    expect(messages('lesson.generate')).not.toContain(claim);
    expect(await requestLesson(ctx, projectId, { kind: 'skill', skillId: skill.skillId })).not.toBe(
      course,
    );
    await updateMaterial(ctx, id, true, null);
    await startInterview(ctx, projectId, interview);
    await work(interviewJobType, createInterviewHandler(generate));
    expect(messages('interview.question')).not.toContain(claim);
    expect(await db.select().from(projects)).toHaveLength(1);
  },
);

databaseTest(
  'unlocatable model quotations fail before any partial extraction is published',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ email: 'quote@example.test', displayName: 'Demo' })
      .returning();
    const ctx = { db, ownerId: owner!.id },
      id = await importMaterial(ctx, '原文写的是核对日期。');
    const fake = new FakeLLM({
      'planner.organize_material': Array.from({ length: 2 }, () => ({
        content: JSON.stringify({
          items: [
            {
              kind: 'concept',
              focus: '如何核对日期？',
              family: '核对日期',
              keywords: [],
              quote: '并不存在的原文',
            },
          ],
        }),
      })),
    });
    await runNextJob(
      db,
      randomUUID(),
      new Map([
        [
          materialJobType,
          createMaterialHandler(createModelAdapter(fake, 'fake').generateStructured),
        ],
      ]),
    );
    const detail = await materialDetail(ctx, id);
    expect(detail?.items).toEqual([]);
    expect(detail?.material.readyAt).toBeNull();
  },
);

databaseTest(
  'imports supported documents by their visible text and keeps a single source per owner',
  async ({ db }) => {
    const [u] = await db
      .insert(users)
      .values({ email: 'formats@example.test', displayName: 'Demo' })
      .returning();
    const ctx = { db, ownerId: u!.id };
    for (const name of ['text-sample.pdf', 'text-sample.docx']) {
      const file = new File(
        [Uint8Array.from(await readFile(new URL('../storage/fixtures/' + name, import.meta.url)))],
        name,
      );
      const id = await importMaterial(ctx, file),
        detail = await materialDetail(ctx, id);
      expect(detail!.material.body.length).toBeGreaterThan(5);
      expect(await importMaterial(ctx, detail!.material.body)).toBe(id);
    }
    const scan = new File(
      [
        Uint8Array.from(
          await readFile(new URL('../storage/fixtures/image-only.pdf', import.meta.url)),
        ),
      ],
      'scan.pdf',
    );
    await expect(importMaterial(ctx, scan)).rejects.toThrow('document_no_text');
    expect(await listMaterials(ctx)).toHaveLength(2);
  },
);

databaseTest(
  'simultaneous files reuse earlier decision names and link each source in the family view',
  async ({ db }) => {
    const [u] = await db
      .insert(users)
      .values({ email: 'families@example.test', displayName: 'Demo' })
      .returning();
    const ctx = { db, ownerId: u!.id },
      first = '如何选取库存记录？',
      second = '门店里哪份库存记录可以采用？';
    await importMaterial(ctx, first);
    await importMaterial(ctx, second);
    const family = '选择适用的库存记录';
    const fake = new FakeLLM({
      'planner.organize_material': [first, second].map((q) => ({
        content: JSON.stringify({
          items: [{ kind: 'question', focus: q, family, quote: q, keywords: ['库存'] }],
        }),
      })),
    });
    const calls = vi.spyOn(fake, 'complete');
    const handlers = new Map([
      [materialJobType, createMaterialHandler(createModelAdapter(fake, 'fake').generateStructured)],
    ]);
    await runNextJob(db, randomUUID(), handlers);
    await runNextJob(db, randomUUID(), handlers);
    expect(JSON.parse(calls.mock.calls[1]![0].messages[0]!.content).families).toContain(family);
    const rows = await activeMaterialFamilies(ctx);
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((r) => r.family)).size).toBe(1);
  },
);

databaseTest(
  'rejects explicit offline interview materials and keeps old records readable',
  async ({ db }) => {
    const [owner] = await db
      .insert(users)
      .values({ email: 'material-scope@example.test', displayName: 'Scope' })
      .returning();
    const ctx = { db, ownerId: owner!.id };
    const roleTitle = '咖啡烘焙师面试';
    const query = '怎么核对变更后的订单记录？';
    await expect(importMaterial(ctx, roleTitle + '\n如何调整烘焙曲线？')).rejects.toMatchObject({
      code: 'internet_role_required',
    });
    await expect(importMaterial(ctx, new File([query], roleTitle + '.txt'))).rejects.toMatchObject({
      code: 'internet_role_required',
    });
    const projectId = randomUUID();
    await createProject(ctx, projectId, { title: '后端项目', roleId: 'backend' });

    const source = await importMaterial(ctx, query);
    const handlers = [
      [
        materialJobType,
        createMaterialHandler(createModelAdapter(new FakeLLM(), 'fake').generateStructured),
      ],
    ] as const;
    await runNextJob(db, 'material-scope', new Map(handlers));
    const before = await materialDetail(ctx, source);
    const [item] = before!.items;
    await db
      .update(personalMaterials)
      .set({ title: roleTitle })
      .where(eq(personalMaterials.id, source));
    expect(await materialDetail(ctx, source)).toMatchObject({ items: [item] });
    expect(await materialCandidates(ctx, projectId, query)).toEqual([]);
    expect(await activeInterviewMaterialItems(ctx, projectId, [item!.id])).toEqual([]);
    await expect(addMaterialTopic(ctx, projectId, item!.id)).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(prepareFromMaterial(ctx, randomUUID(), item!.id)).rejects.toMatchObject({
      code: 'not_found',
    });

    const queued = await importMaterial(ctx, '说说一次团队分歧？');
    await db
      .update(personalMaterials)
      .set({ title: roleTitle })
      .where(eq(personalMaterials.id, queued));
    await runNextJob(db, 'material-scope', new Map(handlers));
    const after = await materialDetail(ctx, queued);
    const [job] = await db.select().from(jobs).where(eq(jobs.id, after!.material.jobId!));
    expect(job).toMatchObject({ status: 'failed', lastError: 'internet_role_required' });
  },
);
