import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, expect, vi } from 'vitest';
import { z } from 'zod';
import { POST as authPost } from '@/app/api/auth/[...all]/route';
import { GET, HEAD } from '@/app/api/media/[assetId]/route';
import { POST } from '@/app/api/projects/[projectId]/media/route';
import { PUT as scheduleRecording } from '@/app/api/projects/[projectId]/recordings/[interviewId]/route';
import { recordingView } from '../services/recordings';
import type { AppDatabase } from '../db/client';
import { mediaAssets, projects } from '../db/schema';
import { databaseTest } from '../db/testing/database-test';

const { database } = vi.hoisted(() => ({ database: vi.fn<() => AppDatabase>() }));
vi.mock('@/server/db/client', () => ({ getDb: database }));
afterEach(() => vi.unstubAllEnvs());

const origin = 'http://localhost:3000';
async function register(email: string) {
  const response = await authPost(
    new Request(origin + '/api/auth/sign-up/email', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Member', email, password: randomUUID() }),
    }),
  );
  expect(response.status).toBe(200);
  const { user } = z.object({ user: z.object({ id: z.uuid() }) }).parse(await response.json());
  return {
    id: user.id,
    cookie: response.headers
      .getSetCookie()
      .map((c) => c.split(';', 1)[0])
      .join('; '),
  };
}
const wav = Buffer.concat([
  Buffer.from('RIFF0000WAVE'),
  Buffer.from(Array.from({ length: 64 }, (_, i) => i)),
]);
function upload(
  projectId: string,
  cookie: string,
  options: { type?: string; consent?: string; data?: Uint8Array; length?: string } = {},
) {
  const headers: Record<string, string> = {
    cookie,
    'content-type': options.type ?? 'audio/wav',
    'x-recording-consent': options.consent ?? 'true',
  };
  if (options.length !== undefined) headers['content-length'] = options.length;
  return POST(
    new Request(origin + '/api/projects/' + projectId + '/media', {
      method: 'POST',
      headers,
      body: Uint8Array.from(options.data ?? wav),
    }),
    { params: Promise.resolve({ projectId }) },
  );
}
function download(
  assetId: string,
  cookie: string,
  headers: Record<string, string> = {},
  method = 'GET',
) {
  const url = origin + '/api/media/' + assetId;
  const handler = method === 'HEAD' ? HEAD : GET;
  return handler(new Request(url, { method, headers: { cookie, ...headers } }), {
    params: Promise.resolve({ assetId }),
  });
}

databaseTest(
  'recording upload and playback enforce project ownership, consent, size, type and byte ranges',
  { timeout: 25000 },
  async ({ db, onTestFinished }) => {
    const root = await mkdtemp(join(tmpdir(), 'preploop-media-route-'));
    onTestFinished(() => rm(root, { recursive: true, force: true }));
    vi.stubEnv('STORAGE_DIR', root);
    vi.stubEnv('MEDIA_MAX_UPLOAD_BYTES', '128');
    vi.stubEnv('BETTER_AUTH_URL', origin);
    vi.stubEnv('BETTER_AUTH_SECRET', randomBytes(32).toString('hex'));
    vi.stubEnv('AUTH_ALLOW_SIGNUP', 'true');
    database.mockReturnValue(db);
    const a = await register('media-a@example.test');
    const b = await register('media-b@example.test');
    const [project] = await db
      .insert(projects)
      .values({ ownerId: a.id, title: 'Test', roleId: 'backend', roleConfigVersion: 'test' })
      .returning();
    const projectId = project!.id;

    expect((await upload(projectId, '')).status).toBe(401);
    const foreignUpload = await upload(projectId, b.cookie);
    expect(foreignUpload.status).toBe(404);
    expect(await foreignUpload.json()).toEqual(await (await upload(randomUUID(), b.cookie)).json());
    expect((await upload(projectId, a.cookie, { consent: 'false' })).status).toBe(400);
    expect((await upload(projectId, a.cookie, { type: 'video/mp4' })).status).toBe(415);
    expect((await upload(projectId, a.cookie, { type: 'audio/ogg' })).status).toBe(415);
    expect((await upload(projectId, a.cookie, { data: new Uint8Array() })).status).toBe(400);
    expect((await upload(projectId, a.cookie, { length: '129' })).status).toBe(413);
    expect((await upload(projectId, a.cookie, { data: new Uint8Array(129) })).status).toBe(413);
    expect((await upload(projectId, a.cookie, { length: '100' })).status).toBe(400);
    expect(await db.select().from(mediaAssets)).toHaveLength(0);

    const created = await upload(projectId, a.cookie, {
      type: 'audio/x-wav',
      length: String(wav.length),
    });
    expect(created.status).toBe(201);
    const { id } = z
      .object({ id: z.uuid(), mimeType: z.literal('audio/wav'), sizeBytes: z.literal(wav.length) })
      .parse(await created.json());
    expect(created.headers.get('location')).toBe('/api/media/' + id);
    const [row] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, id));
    const sha256 = createHash('sha256').update(wav).digest('hex');
    expect(row).toMatchObject({
      ownerId: a.id,
      projectId,
      kind: 'recording',
      sha256,
      storageKey: a.id + '/' + projectId + '/' + id + '.wav',
      durationMs: null,
      interviewId: null,
      consentConfirmedAt: expect.any(Date),
    });
    expect(await readdir(join(root, a.id, projectId))).toEqual([id + '.wav']);
    const otherId = randomUUID();
    await expect(
      db.insert(mediaAssets).values({
        ...row!,
        id: otherId,
        ownerId: b.id,
        storageKey: b.id + '/' + projectId + '/' + otherId + '.wav',
      }),
    ).rejects.toMatchObject({ cause: { code: '23503' } });
    await expect(
      db.insert(mediaAssets).values({
        ...row!,
        id: otherId,
        storageKey: a.id + '/' + projectId + '/' + otherId + '.wav',
        consentConfirmedAt: null,
      }),
    ).rejects.toMatchObject({ cause: { code: '23514' } });

    const entire = await download(id, a.cookie);
    expect(entire.status).toBe(200);
    expect(entire.headers.get('content-type')).toBe('audio/wav');
    expect(entire.headers.get('accept-ranges')).toBe('bytes');
    expect(entire.headers.get('cache-control')).toContain('no-store');
    const etag = '"' + sha256 + '"';
    expect(entire.headers.get('etag')).toBe(etag);
    expect(Buffer.from(await entire.arrayBuffer())).toEqual(wav);
    for (const [value, start, end] of [
      ['bytes=0-0', 0, 0],
      ['bytes=2-8', 2, 8],
      ['bytes=71-', 71, 75],
      ['bytes=-4', 72, 75],
    ] as const) {
      const partial = await download(id, a.cookie, { range: value, 'if-range': etag });
      expect(partial.status).toBe(206);
      expect(partial.headers.get('content-range')).toBe(
        'bytes ' + start + '-' + end + '/' + wav.length,
      );
      expect(partial.headers.get('content-length')).toBe(String(end - start + 1));
      expect(Buffer.from(await partial.arrayBuffer())).toEqual(wav.subarray(start, end + 1));
    }
    const unsatisfiable = await download(id, a.cookie, { range: 'bytes=1000-' });
    expect(unsatisfiable.status).toBe(416);
    expect(unsatisfiable.headers.get('content-range')).toBe('bytes */' + wav.length);
    const changed = await download(id, a.cookie, { range: 'bytes=0-1', 'if-range': '"old"' });
    expect(changed.status).toBe(200);
    expect(Buffer.from(await changed.arrayBuffer())).toEqual(wav);
    expect(
      (await download(id, a.cookie, { 'if-none-match': 'W/' + etag, range: 'bytes=1-2' })).status,
    ).toBe(304);
    expect((await download(id, a.cookie, { 'if-match': '"old"' })).status).toBe(412);
    const head = await download(id, a.cookie, { range: 'bytes=0-1' }, 'HEAD');
    expect(head.status).toBe(200);
    expect(head.headers.get('accept-ranges')).toBe('bytes');
    expect(head.headers.get('etag')).toBe(etag);
    expect(head.body).toBeNull();

    expect((await download(id, '')).status).toBe(401);
    for (const method of ['GET', 'HEAD']) {
      const alien = await download(id, b.cookie, { range: 'bytes=999-' }, method);
      const missing = await download(randomUUID(), b.cookie, { range: 'bytes=999-' }, method);
      expect(alien.status).toBe(404);
      expect(missing.status).toBe(404);
      expect(await alien.text()).toBe(await missing.text());
      expect(alien.headers.get('content-range')).toBeNull();
      expect(alien.headers.get('etag')).toBeNull();
    }
    // The recording endpoint returns an address only after its background job exists.
    const interviewId = randomUUID();
    const schedule = (cookie: string, consent: string) =>
      scheduleRecording(
        new Request(origin + '/api/projects/' + projectId + '/recordings/' + interviewId, {
          method: 'PUT',
          headers: { cookie, 'x-recording-consent': consent, 'content-type': 'audio/wav' },
          body: Uint8Array.from(wav),
        }),
        { params: Promise.resolve({ projectId, interviewId }) },
      );
    expect((await schedule(b.cookie, 'true')).status).toBe(404);
    expect((await schedule(a.cookie, 'false')).status).toBe(400);
    const scheduled = await schedule(a.cookie, 'true');
    expect(scheduled.status).toBe(202);
    expect(await scheduled.json()).toEqual({ interviewId });
    expect((await schedule(a.cookie, 'true')).status).toBe(202);
    expect(await recordingView({ db, ownerId: a.id }, projectId, interviewId)).toMatchObject({
      ready: false,
      job: { status: 'queued' },
    });
    await rm(join(root, row!.storageKey));
    expect((await download(id, a.cookie)).status).toBe(404);
  },
);
