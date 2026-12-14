import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { RecentLessons } from './recent-lessons';

vi.mock('@/components/common/refresh-while-pending', () => ({
  RefreshWhilePending: () => <span data-refresh="true" />,
}));

it('keeps continuation, completed courses, and generation failures discoverable', () => {
  const base = {
    projectId: 'project',
    projectTitle: '岗位准备',
    skillId: 'skill',
    source: { kind: 'skill', skillId: 'skill' } as const,
    progressAt: new Date('2026-12-12T12:00:00Z'),
  };
  const position = { stepId: 'second', step: 2, total: 3, finished: false };
  const html = renderToStaticMarkup(
    <RecentLessons
      courses={{
        inProgress: [{ ...base, id: 'reading', title: '课程一', position, completedAt: null }],
        finished: [
          {
            ...base,
            id: 'completed',
            title: '课程二',
            position,
            completedAt: base.progressAt,
          },
        ],
        ready: [],
      }}
      generation={[
        { ...base, id: 'queued', status: 'queued', updatedAt: base.progressAt },
        { ...base, id: 'failed', status: 'failed', updatedAt: base.progressAt },
      ]}
    />,
  );
  expect(html).toContain('/projects/project/lessons/reading?step=second');
  expect(html).toContain('/projects/project/lessons/completed?step=second');
  expect(html).toContain('接着上次学');
  expect(html).toContain('已完成的课程');
  expect(html).toContain('排队中');
  expect(html).toContain('生成失败');
  expect(html).toContain('data-refresh="true"');
  expect(html).toContain('/projects/project/lessons/failed');
});
