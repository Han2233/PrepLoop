import { afterEach, expect, it, vi } from 'vitest';
import type { ServiceContext } from '@/server/services/context';
import type { OwnerJobSnapshot } from '@/server/services/job-watcher';
import { getOwnerContext } from '@/server/next/auth';
import { getOwnerJobSnapshot } from '@/server/services/job-watcher';
import { GET } from './route';

vi.mock('@/server/next/auth', () => ({ getOwnerContext: vi.fn() }));
vi.mock('@/server/services/job-watcher', () => ({ getOwnerJobSnapshot: vi.fn() }));

afterEach(() => {
  vi.resetAllMocks();
});

it('returns 401 with no-store header when unauthenticated', async () => {
  vi.mocked(getOwnerContext).mockResolvedValue(null);

  const response = await GET(new Request('http://localhost:3000/api/jobs/status'));

  expect(response.status).toBe(401);
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(await response.json()).toEqual({
    error: '请先登录。',
    code: 'unauthenticated',
  });
  expect(getOwnerJobSnapshot).not.toHaveBeenCalled();
});

it('returns 200 with no-store header and owner snapshot when authenticated', async () => {
  const ctx = { ownerId: '00000000-0000-4000-8000-000000000001' } as ServiceContext;
  const snapshot: OwnerJobSnapshot = {
    fingerprint: 'abc123',
    activeCount: 1,
    jobs: [
      {
        id: '00000000-0000-4000-8000-000000000002',
        type: 'review.generate',
        status: 'running',
        step: 'drafting',
        updatedAt: '2026-12-28T10:00:00.000Z',
      },
    ],
  };
  vi.mocked(getOwnerContext).mockResolvedValue(ctx);
  vi.mocked(getOwnerJobSnapshot).mockResolvedValue(snapshot);

  const response = await GET(
    new Request('http://localhost:3000/api/jobs/status?ownerId=attacker-id', {
      headers: { cookie: 'session=valid' },
    }),
  );

  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(await response.json()).toEqual(snapshot);
  expect(getOwnerJobSnapshot).toHaveBeenCalledTimes(1);
  expect(getOwnerJobSnapshot).toHaveBeenCalledWith(ctx);
});

it('returns safe 500 JSON with no-store header when snapshot loading fails unexpectedly', async () => {
  const ctx = { ownerId: '00000000-0000-4000-8000-000000000001' } as ServiceContext;
  const sink = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.mocked(getOwnerContext).mockResolvedValue(ctx);
  vi.mocked(getOwnerJobSnapshot).mockRejectedValue(new Error('secret db detail'));

  const response = await GET(new Request('http://localhost:3000/api/jobs/status'));

  expect(response.status).toBe(500);
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(await response.json()).toEqual({
    error: '服务暂时不可用，请稍后重试。',
    code: 'internal_error',
  });
  expect(sink.mock.calls.flat().join(' ')).not.toContain('secret db detail');
  sink.mockRestore();
});
