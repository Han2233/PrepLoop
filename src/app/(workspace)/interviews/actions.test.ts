import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '@/server/errors';

const mocks = vi.hoisted(() => ({
  requireOwner: vi.fn(),
  startInterview: vi.fn(),
  submitInterviewAnswer: vi.fn(),
  startRetake: vi.fn(),
  revalidatePath: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error('REDIRECT:' + url);
  }),
  notFound: vi.fn(() => {
    throw new Error('NOT_FOUND');
  }),
}));

vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock('next/navigation', () => ({ redirect: mocks.redirect, notFound: mocks.notFound }));
vi.mock('@/server/next/auth', () => ({ requireOwner: mocks.requireOwner }));
vi.mock('@/server/services/interviews', () => ({
  startInterview: mocks.startInterview,
  submitInterviewAnswer: mocks.submitInterviewAnswer,
  finishInterview: vi.fn(),
  interviewView: vi.fn(),
  retryInterview: vi.fn(),
  revealInterviewHint: vi.fn(),
  skipInterviewQuestion: vi.fn(),
}));
vi.mock('@/server/services/retakes', () => ({ startRetake: mocks.startRetake }));
vi.mock('@/server/services/reviews', () => ({ retryReview: vi.fn() }));
vi.mock('@/server/services/review-advance', () => ({ cancelReviewAdvance: vi.fn() }));

import { answer, begin, beginQuick, beginRetake, beginSession } from './actions';

const projectId = '11111111-1111-4111-8111-111111111111';
const interviewId = '22222222-2222-4222-8222-222222222222';
const reviewId = '33333333-3333-4333-8333-333333333333';
const qaItemId = '44444444-4444-4444-8444-444444444444';
const attemptId = '55555555-5555-4555-8555-555555555555';
const ctx = { ownerId: 'owner-1', db: {} };

describe('interview server actions Wave 1 glue', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireOwner.mockResolvedValue(ctx);
  });

  it('shows a useful notice when a legacy role cannot start a new interview', async () => {
    const href = '/projects/' + projectId + '/interviews?notice=internet-role';
    mocks.startInterview.mockRejectedValueOnce(new AppError('internet_role_required'));
    mocks.startInterview.mockRejectedValueOnce(new AppError('internet_role_required'));
    mocks.startInterview.mockRejectedValueOnce(new AppError('internet_role_required'));
    const form = new FormData();
    form.set('round', 'combined');

    await expect(begin(projectId, interviewId)).rejects.toThrow('REDIRECT:' + href);
    await expect(beginQuick(projectId, interviewId)).rejects.toThrow('REDIRECT:' + href);
    await expect(beginSession(projectId, interviewId, form)).rejects.toThrow('REDIRECT:' + href);
    expect(mocks.redirect).toHaveBeenCalledTimes(3);
  });

  it('forwards project_deep_dive round and grilling pressure from beginSession to startInterview', async () => {
    const form = new FormData();
    form.set('round', 'project_deep_dive');
    form.set('minutes', '15');
    form.set('pressure', 'grilling');

    await expect(beginSession(projectId, interviewId, form)).rejects.toThrow(
      'REDIRECT:/projects/' + projectId + '/interviews/' + interviewId,
    );

    expect(mocks.startInterview).toHaveBeenCalledWith(ctx, projectId, interviewId, {
      session: {
        round: 'project_deep_dive',
        minutes: 15,
        pressure: 'grilling',
        areaId: undefined,
        intent: undefined,
      },
      pressure: 'grilling',
      advanceReview: false,
    });
  });

  it('forwards optional scratchpad from answer action to submitInterviewAnswer', async () => {
    const form = new FormData();
    form.set('answer', '先按分库键路由，再做幂等去重。');
    form.set('scratchpadMode', 'code_sql');
    form.set('scratchpadContent', 'SELECT order_id FROM orders WHERE idempotency_key = ?;');

    const error = await answer(projectId, interviewId, 1, '', form);
    expect(error).toBe('');
    expect(mocks.submitInterviewAnswer).toHaveBeenCalledWith(
      ctx,
      projectId,
      interviewId,
      1,
      '先按分库键路由，再做幂等去重。',
      undefined,
      false,
      {
        mode: 'code_sql',
        content: 'SELECT order_id FROM orders WHERE idempotency_key = ?;',
      },
    );
  });

  it('allows submitting scratchpad-only answers and rejects invalid scratchpad modes', async () => {
    const validForm = new FormData();
    validForm.set('answer', '');
    validForm.set('scratchpadMode', 'prd_metrics');
    validForm.set('scratchpadContent', '北极星指标：7 日留存');

    expect(await answer(projectId, interviewId, 1, '', validForm)).toBe('');
    expect(mocks.submitInterviewAnswer).toHaveBeenCalledWith(
      ctx,
      projectId,
      interviewId,
      1,
      '',
      undefined,
      false,
      { mode: 'prd_metrics', content: '北极星指标：7 日留存' },
    );

    const invalidForm = new FormData();
    invalidForm.set('answer', '我的回答');
    invalidForm.set('scratchpadMode', 'invalid_mode');
    invalidForm.set('scratchpadContent', 'some notes');

    expect(await answer(projectId, interviewId, 1, '', invalidForm)).toBe(
      '草稿板内容无效，请检查后重试。',
    );
  });

  it('passes devilMode flag from beginRetake formData to startRetake', async () => {
    await expect(beginRetake(projectId, reviewId, qaItemId, attemptId)).rejects.toThrow(
      'REDIRECT:/projects/' + projectId + '/interviews/' + attemptId,
    );
    expect(mocks.startRetake).toHaveBeenLastCalledWith(
      ctx,
      projectId,
      reviewId,
      qaItemId,
      attemptId,
      { devilMode: false },
    );

    const devilForm = new FormData();
    devilForm.set('devilMode', '1');
    await expect(beginRetake(projectId, reviewId, qaItemId, attemptId, devilForm)).rejects.toThrow(
      'REDIRECT:/projects/' + projectId + '/interviews/' + attemptId,
    );
    expect(mocks.startRetake).toHaveBeenLastCalledWith(
      ctx,
      projectId,
      reviewId,
      qaItemId,
      attemptId,
      { devilMode: true },
    );
  });
});
