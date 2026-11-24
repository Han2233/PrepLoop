import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { NextStepCard } from './next-step';

vi.mock('@/app/(workspace)/interviews/actions', () => ({ begin: vi.fn() }));

it('opens the saved lesson step and shows the route ring from statuses', () => {
  const html = renderToStaticMarkup(
    <NextStepCard
      projectId="p"
      step={{
        kind: 'continue_lesson',
        lessonId: 'l',
        title: '缓存删除失败的补偿',
        position: { stepId: 'step-3', step: 3, total: 6, finished: false },
      }}
      statuses={['demonstrated', 'gap_found', 'unverified', 'reassessed']}
    />,
  );
  expect(html).toContain('下一步 · 继续短课');
  expect(html).toContain('第 3 / 6 步');
  expect(html).toContain('href="/projects/p/lessons/l?step=step-3"');
  // Confirmed means demonstrated or reassessed: 2 of the 4 route skills.
  expect(html).toContain('路线共 4 项技能，待验证 1，发现缺口 1，已学习 0，已展现 1，已复测 1');
  expect(html).toContain('完成短课不等于掌握，需要复测确认');
});

it('summarises a review with counts from its kept findings and no ring without a route', () => {
  const html = renderToStaticMarkup(
    <NextStepCard
      projectId="p"
      step={{ kind: 'view_review', reviewId: 'r', interviewAt: new Date('2026-11-23T10:00:00') }}
      statuses={[]}
      reviewCounts={{ demonstrated: 2, practice: 1, clarify: 0 }}
    />,
  );
  expect(html).toContain('下一步 · 查看复盘');
  expect(html).toContain('href="/projects/p/reviews/r"');
  expect(html).toContain('待练习 1');
  expect(html).not.toContain('已展现或已复测');
});
