import { randomUUID } from 'node:crypto';
import { renderToStaticMarkup } from 'react-dom/server';
import type * as navigation from 'next/navigation';
import { expect, it, vi } from 'vitest';
import LearningPage from '@/app/(workspace)/learning/page';
import { pendingActionsByReview } from '../services/action-plans';

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof navigation>()),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('../services/classroom', () => ({
  learningSpaceLessons: async () => ({ inProgress: [], finished: [], ready: [] }),
  lessonGenerationList: async () => [],
}));
vi.mock('./auth', () => ({ requireOwner: vi.fn() }));
vi.mock('../services/action-plans', () => ({ pendingActionsByReview: vi.fn() }));

type Review = Awaited<ReturnType<typeof pendingActionsByReview>>[number];
function review(items: Review['items'], ranking: Review['ranking'] = 'planned'): Review {
  return {
    reviewId: randomUUID(),
    projectId: randomUUID(),
    projectTitle: '练习项目',
    interviewedAt: new Date('2026-11-20T10:00:00Z'),
    ranking,
    items,
  };
}

it.each([
  ['learn', '针对性学习'],
  ['re_answer', '重新回答'],
  ['supply_facts', '补充我的经历'],
  ['clarify', '补充或澄清'],
] as const)('links a pending %s action to its exact report finding', async (activity, label) => {
  const findingId = randomUUID();
  const entry = review([
    {
      key: activity + ':' + findingId,
      activity,
      findingIds: [findingId],
      reason: null,
      instructions: ['针对这次回答的具体建议。'],
    },
  ]);
  vi.mocked(pendingActionsByReview).mockResolvedValue([entry]);
  const page = renderToStaticMarkup(await LearningPage());
  expect(page).toContain(label);
  expect(page).toContain('针对这次回答的具体建议。');
  expect(page).toContain(
    '/projects/' + entry.projectId + '/reviews/' + entry.reviewId + '#f-' + findingId,
  );
  expect(page.includes('开始短课')).toBe(activity === 'learn');
});

it('numbers each review’s actions in the planner’s order with reasons and one lesson per skill', async () => {
  const [a, b, c] = [randomUUID(), randomUUID(), randomUUID()];
  vi.mocked(pendingActionsByReview).mockResolvedValue([
    review([
      {
        key: 'learn:cache',
        activity: 'learn',
        findingIds: [a, b],
        reason: '这项在准备路线第 1 个方向，后面的复测题会用到它。',
        instructions: ['学习删除失败后的补偿。', '学习延迟双删的间隔取值。'],
      },
      {
        key: 're_answer:' + c,
        activity: 're_answer',
        findingIds: [c],
        reason: '学完补偿方式后再整理回答。',
        instructions: ['整理后重新回答。'],
      },
    ]),
  ]);
  const page = renderToStaticMarkup(await LearningPage());
  expect(page.match(/开始短课/g)).toHaveLength(1);
  expect(page).toContain('合并了 2 条建议');
  expect(page).toContain('已按准备路线排序');
  expect(page.indexOf('学习延迟双删的间隔取值。')).toBeLessThan(page.indexOf('整理后重新回答。'));
  expect(page).toContain('这项在准备路线第 1 个方向，后面的复测题会用到它。');
  expect(page).toMatch(/>1<\/span>.*>2<\/span>/s);
});

it('points users without pending actions back to their interviews', async () => {
  vi.mocked(pendingActionsByReview).mockResolvedValue([]);
  const page = renderToStaticMarkup(await LearningPage());
  expect(page).toContain('暂时没有待处理的行动建议');
  expect(page).toContain('我的短课');
  expect(page).toContain('复盘待办');
  expect(page).toContain('href="/interviews"');
  expect(page).not.toContain('查看回答原话');
});
