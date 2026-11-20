import { eq } from 'drizzle-orm';
import { expect, vi } from 'vitest';
import * as repository from '../db/repositories/media-assets';
import { mediaAssets, projects, users } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';
import { MemoryFileStorage } from '../storage/memory-file-storage';
import { uploadRecording } from './media';

databaseTest(
  'keeps a committed file after a lost acknowledgement and cleans up a rejected insert',
  async ({ db }) => {
    const [user] = await db
      .insert(users)
      .values({ email: 'upload@example.test', displayName: 'Test' })
      .returning();
    const ctx = { db, ownerId: user!.id };
    const [project] = await db
      .insert(projects)
      .values({ ownerId: ctx.ownerId, title: 'Test', roleId: 'backend', roleConfigVersion: 'test' })
      .returning();
    const projectId = project!.id;
    const store = new MemoryFileStorage();
    const bytes = Buffer.from('RIFF0000WAVEtest');
    const input = () => ({
      projectId,
      consentConfirmed: true,
      contentType: 'audio/wav',
      contentLength: null,
      body: new Blob([bytes]).stream(),
    });
    const insert = repository.insertMediaAsset;
    const putSpy = vi.spyOn(store, 'put');
    const insertSpy = vi.spyOn(repository, 'insertMediaAsset');
    try {
      insertSpy.mockImplementationOnce(async (ctx, asset) => {
        await insert(ctx, asset);
        throw new Error('Acknowledgement lost');
      });
      const created = await uploadRecording(ctx, input(), store);
      expect(created?.sizeBytes).toBe(bytes.length);
      expect(await store.stat(putSpy.mock.calls[0]![0])).toEqual({ sizeBytes: bytes.length });
      insertSpy.mockImplementationOnce(async () => {
        throw new Error('Insert rejected');
      });
      await expect(uploadRecording(ctx, input(), store)).rejects.toThrow('Insert rejected');
      expect(await store.stat(putSpy.mock.calls[1]![0])).toBeNull();
      expect(
        await db.select().from(mediaAssets).where(eq(mediaAssets.ownerId, ctx.ownerId)),
      ).toHaveLength(1);
    } finally {
      insertSpy.mockRestore();
    }
  },
);
