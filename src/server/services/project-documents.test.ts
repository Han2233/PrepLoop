import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { and, eq } from 'drizzle-orm';
import { expect, vi } from 'vitest';
import type { AppDatabase } from '../db/client';
import * as documents from '../db/repositories/project-documents';
import { mediaAssets, projectDocuments, projects, users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { MemoryFileStorage } from '../storage/memory-file-storage';
import { getMediaDownload } from './media';
import { projectDocumentWorkspace, saveProjectDocument } from './project-documents';
import { createProject, listProjects, projectOverview, projectRoles } from './projects';

async function owners(db: AppDatabase) {
  const [one, two] = await db
    .insert(users)
    .values(['one', 'two'].map((name) => ({ displayName: name, email: name + '@example.test' })))
    .returning();
  return [
    { db, ownerId: one!.id },
    { db, ownerId: two!.id },
  ] as const;
}

databaseTest(
  'creates once from a catalog role and pins the configuration version on the server',
  async ({ db }) => {
    const [ctx, other] = await owners(db);
    const id = randomUUID();
    const input = {
      title: ' 第二个岗位 ',
      roleId: 'backend',
      ownerId: other.ownerId,
      roleConfigVersion: 'forged',
    };
    await createProject(ctx, id, input);
    await createProject(ctx, id, input);
    expect(await listProjects(ctx)).toHaveLength(1);
    expect((await projectOverview(ctx, id))?.project).toMatchObject({
      title: '第二个岗位',
      roleId: 'backend',
      roleConfigVersion: expect.not.stringMatching(/forged/),
    });
    expect(await listProjects(other)).toEqual([]);
    expect(await projectOverview(other, id)).toBeNull();
    expect((await projectRoles()).map((r) => r.id)).toEqual(
      expect.arrayContaining(['ai_app', 'backend']),
    );
    await expect(createProject(ctx, id, { ...input, title: '别的名字' })).rejects.toMatchObject({
      code: 'conflict',
    });
    await expect(
      createProject(ctx, randomUUID(), { ...input, roleId: 'missing' }),
    ).rejects.toMatchObject({ code: 'role_unavailable' });
  },
);

databaseTest(
  'versions each kind within one project and prevents access across projects, kinds and users',
  async ({ db }) => {
    const [ctx, other] = await owners(db);
    const p = (await createProject(ctx, randomUUID(), { title: '岗位甲', roleId: 'backend' })).id;
    const q = (await createProject(ctx, randomUUID(), { title: '岗位乙', roleId: 'ai_app' })).id;
    const first = randomUUID(),
      jd = randomUUID();
    const initial = { mode: 'text', text: '第一版正文' } as const;
    await saveProjectDocument(ctx, p, 'resume', first, initial);
    await saveProjectDocument(ctx, p, 'job_description', jd, { mode: 'text', text: '岗位职责' });
    const updated = await Promise.all(
      ['第二份', '第三份'].map((text) =>
        saveProjectDocument(ctx, p, 'resume', randomUUID(), { mode: 'text', text }),
      ),
    );
    expect(updated).toHaveLength(2);
    expect((await saveProjectDocument(ctx, p, 'resume', first, initial)).created).toBe(false);
    const old = await projectDocumentWorkspace(ctx, p, 'resume', first);
    expect(old?.selected).toMatchObject({ versionNo: 1, text: initial.text });
    expect(old?.history.map((v) => v.versionNo)).toEqual([3, 2, 1]);
    expect((await projectDocumentWorkspace(ctx, p, 'resume'))?.selected?.versionNo).toBe(3);
    expect((await projectDocumentWorkspace(ctx, p, 'job_description'))?.selected).toMatchObject({
      id: jd,
      versionNo: 1,
    });
    expect((await projectOverview(ctx, p))?.documents).toHaveLength(2);
    expect((await projectOverview(ctx, q))?.documents).toEqual([]);
    expect(await projectDocumentWorkspace(other, p, 'resume', first)).toBeNull();
    expect(await projectDocumentWorkspace(ctx, q, 'resume', first)).toBeNull();
    expect(await projectDocumentWorkspace(ctx, p, 'job_description', first)).toBeNull();
    await expect(
      saveProjectDocument(other, p, 'resume', randomUUID(), initial),
    ).rejects.toMatchObject({ code: 'project_not_found' });
    await expect(
      saveProjectDocument(ctx, p, 'resume', first, { mode: 'text', text: '覆盖旧版' }),
    ).rejects.toMatchObject({ code: 'conflict' });
    await expect(
      db
        .update(projects)
        .set({ currentResumeId: first })
        .where(and(eq(projects.ownerId, ctx.ownerId), eq(projects.id, q))),
    ).rejects.toThrow();
  },
);

databaseTest(
  'keeps privately downloadable originals and cleans up bytes on retry and rollback',
  async ({ db, onTestFinished }) => {
    const [ctx, other] = await owners(db);
    const p = (await createProject(ctx, randomUUID(), { title: '文件项目', roleId: 'ai_app' })).id;
    const store = new MemoryFileStorage();
    const data = Uint8Array.from(
      await readFile(new URL('../storage/fixtures/text-sample.docx', import.meta.url)),
    );
    const input = { mode: 'file', file: new File([data], '虚构材料.docx') } as const;
    const id = randomUUID();
    const put = vi.spyOn(store, 'put');
    const append = documents.appendDocument;
    const spy = vi.spyOn(documents, 'appendDocument');
    onTestFinished(() => {
      put.mockRestore();
      spy.mockRestore();
    });
    spy.mockImplementationOnce(async (...args) => {
      await append(...args);
      throw new Error('Lost commit acknowledgement');
    });
    await saveProjectDocument(ctx, p, 'resume', id, input, store);
    const selected = (await projectDocumentWorkspace(ctx, p, 'resume'))?.selected;
    expect(selected).toMatchObject({
      versionNo: 1,
      sourceName: '虚构材料.docx',
      text: '岗位材料提取样例\n处理 A & B 的记录。',
    });
    const original = await getMediaDownload(ctx, selected!.sourceAssetId!, store);
    expect(original?.attachment).toBe(true);
    expect(Buffer.from(await new Response(await original!.read()).arrayBuffer())).toEqual(
      Buffer.from(data),
    );
    expect(await getMediaDownload(other, selected!.sourceAssetId!, store)).toBeNull();
    expect((await saveProjectDocument(ctx, p, 'resume', id, input, store)).created).toBe(false);
    expect(await store.stat(put.mock.calls[1]![0])).toBeNull();
    spy.mockRejectedValueOnce(new Error('Rejected'));
    await expect(saveProjectDocument(ctx, p, 'resume', randomUUID(), input, store)).rejects.toThrow(
      'Rejected',
    );
    expect(await store.stat(put.mock.calls[2]![0])).toBeNull();
    expect(await db.select().from(mediaAssets)).toHaveLength(1);
    expect(await db.select().from(projectDocuments)).toHaveLength(1);
  },
);
