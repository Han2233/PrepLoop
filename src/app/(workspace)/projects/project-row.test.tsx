import { renderToStaticMarkup as render } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { nextStepText, ProjectRow } from './project-row';

const project = { id: 'p1', title: '后端实习', updatedAt: new Date('2026-11-24T02:00:00Z') };

describe('nextStepText', () => {
  it('names each next step the project page can choose', () => {
    expect(nextStepText({ kind: 'continue_interview', interviewId: 'i', retake: false })).toBe(
      '继续进行中的面试',
    );
    expect(nextStepText({ kind: 'continue_interview', interviewId: 'i', retake: true })).toBe(
      '继续原题复测',
    );
    expect(
      nextStepText({
        kind: 'continue_lesson',
        lessonId: 'l',
        title: '删除失败的补偿',
        position: { stepId: 's3', step: 3, total: 6, finished: false },
      }),
    ).toBe('继续短课「删除失败的补偿」· 第 3 / 6 步');
    expect(
      nextStepText({
        kind: 'view_review',
        reviewId: 'r',
        interviewAt: new Date('2026-11-23T02:00:00Z'),
      }),
    ).toBe('查看 11 月 23 日面试的复盘');
    expect(nextStepText({ kind: 'start_interview' })).toBe('查看今天的练习建议');
  });
});

describe('ProjectRow', () => {
  it('shows the next step, the latest interview and open actions', () => {
    const html = render(
      <ProjectRow
        project={project}
        role="后端开发"
        context={{
          step: { kind: 'start_interview' },
          latest: {
            retake: false,
            startedAt: new Date('2026-11-23T02:00:00Z'),
            state: 'reviewed',
            label: '已复盘',
            uploaded: false,
          },
          pending: 3,
        }}
      />,
    );
    expect(html).toContain('href="/projects/p1"');
    expect(html).toContain('下一步：查看今天的练习建议');
    expect(html).toContain('最近面试 11 月 23 日 · 已复盘');
    expect(html).toContain('待完成 3 项');
  });
  it('says when there is no interview yet and while the route is being planned', () => {
    const fresh = render(
      <ProjectRow
        project={project}
        role="后端开发"
        context={{ step: { kind: 'start_interview' }, latest: null, pending: 0 }}
      />,
    );
    expect(fresh).toContain('还没有面试');
    expect(fresh).not.toContain('待完成');
    const planning = render(
      <ProjectRow project={{ ...project, planning: true }} role="正在整理方向" />,
    );
    expect(planning).toContain('正在规划练习路线');
    expect(planning).not.toContain('下一步');
  });

  it('displays the canonical concise project heading instead of a raw long paragraph', () => {
    const goal = '我下周面试后端开发实习，想练一次订单超时和 MySQL 事务隔离级别。';
    const html = render(
      <ProjectRow
        project={{
          id: 'p2',
          title: goal + '面试准备',
          roleLabel: null,
          updatedAt: new Date('2026-11-24T02:00:00Z'),
        }}
        role="正在整理方向"
        roles={['后端开发', 'AI 应用开发']}
      />,
    );
    expect(html).toContain('后端开发面试准备');
    expect(html).not.toContain('MySQL 事');
  });
});
