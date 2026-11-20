import { afterEach, expect, it, vi } from 'vitest';
import { AppError, publicError, type AppErrorCode } from '../errors';
import { logEvent } from '../logger';
import { withApiErrors } from './api-errors';

afterEach(() => vi.restoreAllMocks());

it.each<[AppErrorCode, number]>([
  ['not_found', 404],
  ['forbidden', 403],
  ['validation', 400],
  ['conflict', 409],
  ['provider_error', 502],
  ['rate_limited', 429],
  ['too_large', 413],
  ['unsupported_type', 415],
])('maps the trusted %s code to its HTTP status', (code, status) => {
  expect(publicError(new AppError(code))).toMatchObject({
    code,
    status,
    message: expect.stringMatching(/[\u3400-\u9fff]/),
  });
});

it('serializes safe JSON fields, hides unknown failures and keeps HEAD bodies empty', async () => {
  const sink = vi.spyOn(console, 'error').mockImplementation(() => {});
  const fail = async (): Promise<Response> => {
    throw new Error('private detail from an upstream service');
  };
  const response = await withApiErrors(new Request('https://example.test'), 'account.read', fail);
  expect(response.status).toBe(500);
  expect(await response.json()).toEqual({
    error: '服务暂时不可用，请稍后重试。',
    code: 'internal_error',
  });
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(JSON.parse(sink.mock.calls[0]![0])).toEqual({
    time: expect.any(String),
    level: 'error',
    event: 'request.failed',
    operation: 'account.read',
    code: 'internal_error',
  });
  const head = await withApiErrors(
    new Request('https://example.test', { method: 'HEAD' }),
    'media.download',
    async () => {
      throw new AppError('media_not_found');
    },
  );
  expect(head.status).toBe(404);
  expect(await head.text()).toBe('');
  const extra = {
    event: 'request.failed',
    operation: 'media.upload',
    code: 'internal_error',
    payload: 'private detail',
    headers: { authorization: 'private detail' },
  } as const;
  logEvent(extra);
  expect(sink.mock.calls.flat().join(' ')).not.toContain('private detail');
});
