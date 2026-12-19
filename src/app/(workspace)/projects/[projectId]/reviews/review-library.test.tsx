import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { ReviewLibrary } from './review-library';

vi.mock('@/components/common/refresh-while-pending', () => ({
  RefreshWhilePending: () => null,
}));

const session = {
  id: 'original',
  projectId: 'project',
  source: 'mock',
  status: 'completed',
  reviewId: 'original-report',
  startedAt: new Date('2026-12-01T01:00:00Z'),
  endedAt: new Date('2026-12-01T02:00:00Z'),
};

it('offers starting a mock interview and importing a recording when there are no reports', () => {
  const html = renderToStaticMarkup(<ReviewLibrary projectId="project" sessions={[]} />);
  expect(html).toContain('还没有可以复盘的回答');
  expect(html).toContain('href="/projects/project/interviews"');
  expect(html).toContain('href="/projects/project/recordings/new"');
});

it('separates processing and unfinished retakes from finished reports, newest first', () => {
  const html = renderToStaticMarkup(
    <ReviewLibrary
      projectId="project"
      sessions={[
        session,
        {
          ...session,
          id: 'retake',
          source: 'retake',
          reviewId: 'retake-report',
          endedAt: new Date('2026-12-02T02:00:00Z'),
        },
        { ...session, id: 'pending', reviewId: null, reviewStatus: 'queued' },
        { ...session, id: 'upload', source: 'upload', reviewId: null },
        { ...session, id: 'resume', source: 'retake', status: 'awaiting_answer', reviewId: null },
        { ...session, id: 'ordinary-mock', status: 'awaiting_answer', reviewId: null },
      ]}
    />,
  );
  expect(html).toContain('原题复测');
  expect(html).toContain('继续复测');
  expect(html).toContain('复盘排队中');
  expect(html).toContain('待校对转写');
  expect(html).toContain('href="/projects/project/interviews/resume"');
  expect(html).toContain('href="/projects/project/interviews/pending"');
  expect(html).toContain('href="/projects/project/recordings/upload"');
  expect(html).not.toContain('ordinary-mock');
  expect(html.indexOf('/reviews/retake-report')).toBeLessThan(
    html.indexOf('/reviews/original-report'),
  );
});

it('links this project’s pending tasks to exact findings and groups overflow separately', () => {
  const item = { activity: 'learn' as const, instructions: ['核对缓存失效的顺序'] };
  const own = {
    projectId: 'project',
    reviewId: 'original-report',
    interviewedAt: session.startedAt,
    items: Array.from({ length: 4 }, (_, i) => ({
      ...item,
      key: String(i),
      findingIds: ['finding-' + i],
    })),
  };
  const html = renderToStaticMarkup(
    <ReviewLibrary
      projectId="project"
      sessions={[session]}
      pendingReviews={[
        own,
        {
          ...own,
          projectId: 'other-project',
          items: [{ ...item, key: 'other', findingIds: ['other'] }],
        },
        { ...own, reviewId: 'unlisted-report' },
      ]}
    />,
  );
  expect(html).toContain('/projects/project/reviews/original-report#f-finding-0');
  expect(html).toContain('另有 1 项');
  expect(html).not.toContain('other-project');
  expect(html).not.toContain('unlisted-report');
});

it('shows a same-question comparison when there are no pending tasks', () => {
  const html = renderToStaticMarkup(
    <ReviewLibrary
      projectId="project"
      sessions={[{ ...session, source: 'retake' }]}
      comparisons={[{ qaItemId: 'repeat-answer', reviewId: 'original-report' }]}
    />,
  );
  expect(html).toContain('看回答对比');
  expect(html).toContain('/projects/project/compare/repeat-answer?review=original-report');
  expect(html).not.toContain('待补强');
});
