import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '@/server/errors';
import type * as LessonSpeakBack from '@/server/services/lesson-speak-back';

const mockGetOwnerContext = vi.hoisted(() => vi.fn());
const mockGradeLessonSpeakBack = vi.hoisted(() => vi.fn());

vi.mock('@/server/next/auth', () => ({
  getOwnerContext: mockGetOwnerContext,
}));

vi.mock('@/server/services/lesson-speak-back', async (importOriginal) => {
  const actual = await importOriginal<typeof LessonSpeakBack>();
  return {
    ...actual,
    gradeLessonSpeakBack: mockGradeLessonSpeakBack,
  };
});

import { POST } from './route';

function makeRequest(body: unknown, headers: Record<string, string> = {}) {
  return new Request('http://localhost:3000/api/lessons/test/speak-back', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('POST /api/lessons/[lessonId]/speak-back', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns 401 when unauthenticated', async () => {
    mockGetOwnerContext.mockResolvedValueOnce(null);
    const res = await POST(makeRequest({ answer: '这是一个足够长的口述回答。' }), {
      params: Promise.resolve({ lessonId: randomUUID() }),
    });
    expect(res.status).toBe(401);
    expect(mockGradeLessonSpeakBack).not.toHaveBeenCalled();
  });

  it('returns 400 when answer is shorter than 5 characters or content-type is not JSON', async () => {
    mockGetOwnerContext.mockResolvedValue({ ownerId: randomUUID(), db: {} });

    const shortRes = await POST(makeRequest({ answer: '太短了' }), {
      params: Promise.resolve({ lessonId: randomUUID() }),
    });
    expect(shortRes.status).toBe(400);

    const wrongTypeRes = await POST(
      new Request('http://localhost:3000/api/lessons/test/speak-back', {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: '这是一个足够长的纯文本。',
      }),
      { params: Promise.resolve({ lessonId: randomUUID() }) },
    );
    expect(wrongTypeRes.status).toBe(400);
    expect(mockGradeLessonSpeakBack).not.toHaveBeenCalled();
  });

  it('returns 404 for malformed lessonId or cross-user lesson access', async () => {
    const outsiderCtx = { ownerId: randomUUID(), db: {} };
    mockGetOwnerContext.mockResolvedValue(outsiderCtx);

    const badIdRes = await POST(makeRequest({ answer: '这是一个足够长的口述回答。' }), {
      params: Promise.resolve({ lessonId: 'not-a-uuid' }),
    });
    expect(badIdRes.status).toBe(404);

    const otherLessonId = randomUUID();
    mockGradeLessonSpeakBack.mockRejectedValueOnce(new AppError('not_found'));
    const crossUserRes = await POST(makeRequest({ answer: '尝试访问他人课程的口述回答。' }), {
      params: Promise.resolve({ lessonId: otherLessonId }),
    });
    expect(crossUserRes.status).toBe(404);
    expect(mockGradeLessonSpeakBack).toHaveBeenCalledWith(
      outsiderCtx,
      otherLessonId,
      '尝试访问他人课程的口述回答。',
      undefined,
      expect.any(AbortSignal),
    );
  });

  it('returns 200 with SpeakBackGrade JSON and private headers for owned lesson', async () => {
    const ownerCtx = { ownerId: randomUUID(), db: {} };
    const lessonId = randomUUID();
    mockGetOwnerContext.mockResolvedValueOnce(ownerCtx);
    mockGradeLessonSpeakBack.mockResolvedValueOnce({
      hitSignals: ['先给结论并点出核心问题'],
      missedSignals: ['给出异常兜底方案'],
      polishTip: '结尾补上一句触发异常时的回滚条件。',
    });

    const res = await POST(makeRequest({ answer: '我先给出核心结论，再解释机制权衡。' }), {
      params: Promise.resolve({ lessonId }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('private');
    expect(await res.json()).toEqual({
      hitSignals: ['先给结论并点出核心问题'],
      missedSignals: ['给出异常兜底方案'],
      polishTip: '结尾补上一句触发异常时的回滚条件。',
    });
  });
});
