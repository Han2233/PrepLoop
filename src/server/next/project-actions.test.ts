import { randomUUID } from 'node:crypto';
import { expect, vi } from 'vitest';
import { newProject, saveDocument } from '@/app/(workspace)/projects/actions';
import { users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { projectDocumentWorkspace } from '../services/project-documents';
import { requireOwner } from './auth';

vi.mock('./auth', () => ({ requireOwner: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

databaseTest(
  'form actions use the session owner, report field errors and protect document writes',
  async ({ db }) => {
    const [one, two] = await db
      .insert(users)
      .values(['one', 'two'].map((name) => ({ email: name + '@example.test', displayName: name })))
      .returning();
    const owner = { db, ownerId: one!.id };
    vi.mocked(requireOwner).mockResolvedValue(owner);
    const project = randomUUID();
    const form = new FormData();
    form.set('ownerId', two!.id);
    form.set('title', '接口开发准备');
    form.set('roleId', 'backend');
    await expect(newProject(project, {}, form)).rejects.toMatchObject({
      digest: expect.stringContaining('NEXT_REDIRECT'),
    });
    const version = randomUUID();
    form.set('mode', 'text');
    form.set('text', ' ');
    expect(await saveDocument(project, 'resume', version, {}, form)).toMatchObject({
      errors: { text: expect.any(String) },
    });
    form.set('text', '测试表单中的虚构资料。');
    await expect(saveDocument(project, 'resume', version, {}, form)).rejects.toMatchObject({
      digest: expect.stringContaining('NEXT_REDIRECT'),
    });
    expect((await projectDocumentWorkspace(owner, project, 'resume'))?.selected?.text).toBe(
      form.get('text'),
    );
    vi.mocked(requireOwner).mockResolvedValue({ db, ownerId: two!.id });
    form.set('ownerId', one!.id);
    await expect(saveDocument(project, 'resume', randomUUID(), {}, form)).rejects.toMatchObject({
      digest: 'NEXT_HTTP_ERROR_FALLBACK;404',
    });
    expect((await projectDocumentWorkspace(owner, project, 'resume'))?.history).toHaveLength(1);
  },
);
