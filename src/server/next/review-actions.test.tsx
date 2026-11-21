import { randomUUID } from 'node:crypto';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import LearningPage from '@/app/(workspace)/learning/page';
import { listPendingReviewActions } from '../services/reviews';

vi.mock('./auth', () => ({ requireOwner: vi.fn() }));
vi.mock('../services/reviews', () => ({ listPendingReviewActions: vi.fn() }));

it.each([
  ['learn', '针对性学习'],
  ['re_answer', '重新回答'],
  ['supply_facts', '补充我的经历'],
  ['clarify', '补充或澄清'],
] as const)('links a pending %s action to its exact report finding', async (activity, label) => {
  const task = {
    activity,
    projectId: randomUUID(),
    reviewId: randomUUID(),
    findingId: randomUUID(),
    projectTitle: '练习项目',
    interviewedAt: new Date('2026-11-20T10:00:00Z'),
    instruction: '针对这次回答的具体建议。',
  };
  vi.mocked(listPendingReviewActions).mockResolvedValue([task]);
  const page = renderToStaticMarkup(await LearningPage());
  expect(page).toContain('aria-label="' + label + '"');
  expect(page).toContain(task.instruction);
  expect(page).toContain(
    '/projects/' + task.projectId + '/reviews/' + task.reviewId + '#f-' + task.findingId,
  );
});

it('points users without pending actions back to their interviews', async () => {
  vi.mocked(listPendingReviewActions).mockResolvedValue([]);
  const page = renderToStaticMarkup(await LearningPage());
  expect(page).toContain('暂时没有待处理的行动建议');
  expect(page).toContain('href="/interviews"');
  expect(page).not.toContain('查看回答原话');
});
