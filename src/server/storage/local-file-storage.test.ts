import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, onTestFinished, vi } from 'vitest';
import { LocalFileStorage } from './local-file-storage';
import { MemoryFileStorage } from './memory-file-storage';
import { UploadError } from './file-storage';

function input(...parts: string[]) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of parts) controller.enqueue(Buffer.from(part));
      controller.close();
    },
  });
}
function key() {
  return [randomUUID(), randomUUID(), randomUUID() + '.wav'].join('/');
}

it.each(['disk', 'memory'])(
  '%s storage round-trips bytes, exclusive writes, ranges, hash and removal',
  async (mode) => {
    const dir = await mkdtemp(join(tmpdir(), 'preploop-store-'));
    onTestFinished(() => rm(dir, { recursive: true, force: true }));
    const store = mode === 'disk' ? new LocalFileStorage(dir) : new MemoryFileStorage();
    const path = key();
    expect(await store.get(path)).toBeNull();
    expect(await store.stat(path)).toBeNull();
    const readPrefix = vi.fn();
    expect(
      await store.put(path, input('abc', 'defg', 'hij'), {
        maxBytes: 10,
        expectedBytes: 10,
        inspectPrefix: readPrefix,
      }),
    ).toEqual({
      sizeBytes: 10,
      sha256: createHash('sha256').update('abcdefghij').digest('hex'),
    });
    expect(readPrefix.mock.calls).toEqual([[Buffer.from('abcdefghij')]]);
    expect(await store.stat(path)).toEqual({ sizeBytes: 10 });
    await expect(store.put(path, input('new'), { maxBytes: 10 })).rejects.toThrow();
    expect(await new Response(await store.get(path)).text()).toBe('abcdefghij');
    expect(await new Response(await store.get(path, { start: 2, end: 5 })).text()).toBe('cdef');
    await store.delete(path);
    await store.delete(path);
    expect(await store.stat(path)).toBeNull();
  },
);

it('removes partial files on overflow, invalid headers, length mismatch and interrupted input', async ({
  onTestFinished,
}) => {
  const dir = await mkdtemp(join(tmpdir(), 'preploop-fail-'));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const store = new LocalFileStorage(dir);
  const path = key();
  const folder = join(dir, ...path.split('/').slice(0, 2));
  const cancel = vi.fn();
  const large = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(Buffer.from('ab'));
      c.enqueue(Buffer.from('cd'));
    },
    cancel,
  });
  await expect(store.put(path, large, { maxBytes: 3 })).rejects.toMatchObject({
    code: 'too_large',
  });
  expect(cancel).toHaveBeenCalledOnce();
  await expect(
    store.put(path, input('abc'), { maxBytes: 10, expectedBytes: 7 }),
  ).rejects.toMatchObject({ code: 'invalid_length' });
  await expect(
    store.put(path, input('abc'), { maxBytes: 10, expectedBytes: 2 }),
  ).rejects.toMatchObject({ code: 'invalid_length' });
  await expect(store.put(path, input(), { maxBytes: 10 })).rejects.toMatchObject({ code: 'empty' });
  await expect(
    store.put(path, input('no'), {
      maxBytes: 100,
      inspectPrefix() {
        throw new UploadError('unsupported_type');
      },
    }),
  ).rejects.toMatchObject({ code: 'unsupported_type' });
  let pulls = 0;
  const interrupted = new ReadableStream<Uint8Array>({
    pull(c) {
      if (pulls++) c.error(new Error('source closed'));
      else c.enqueue(Buffer.from('incomplete'));
    },
  });
  await expect(store.put(path, interrupted, { maxBytes: 100 })).rejects.toThrow('source closed');
  expect(await readdir(folder)).toEqual([]);
  expect(await store.get(path)).toBeNull();
});

it('publishes exactly one complete file for concurrent writes to a key', async ({
  onTestFinished,
}) => {
  const dir = await mkdtemp(join(tmpdir(), 'preploop-writes-'));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const store = new LocalFileStorage(dir);
  const path = key();
  const bodies = ['first file', 'second file'];
  const outcomes = await Promise.allSettled(
    bodies.map((text) => store.put(path, input(text), { maxBytes: 100 })),
  );
  expect(outcomes.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  expect(await new Response(await store.get(path)).text()).toBe(
    bodies[outcomes.findIndex((result) => result.status === 'fulfilled')],
  );
  expect(await readdir(join(dir, ...path.split('/').slice(0, 2)))).toEqual([path.split('/')[2]]);
});

it('limits keys to the private storage namespace', async () => {
  expect(() => new LocalFileStorage(join('public', 'media'))).toThrow('private storage');
  await expect(new LocalFileStorage(tmpdir()).get('not-a-storage-key')).rejects.toThrow();
});
