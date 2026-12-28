import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { NextStepCard } from './next-step';

vi.mock('@/app/(workspace)/interviews/actions', () => ({ begin: vi.fn() }));

it('opens the saved lesson step when a lesson has no matching route topic', () => {
  const html = renderToStaticMarkup(
    <NextStepCard
      projectId="p"
      step={{
        kind: 'continue_lesson',
        lessonId: 'l',
        title: '缓存删除失败的补偿',
        position: { stepId: 'step-3', step: 3, total: 6, finished: false },
      }}
    />,
  );
  expect(html).toContain('下一步 · 继续短课');
  expect(html).toContain('第 3 / 6 步');
  expect(html).toContain('href="/projects/p/lessons/l?step=step-3"');
});

it('summarises a review with counts from its kept findings and no ring without a route', () => {
  const html = renderToStaticMarkup(
    <NextStepCard
      projectId="p"
      step={{ kind: 'view_review', reviewId: 'r', interviewAt: new Date('2026-11-23T10:00:00') }}
      reviewCounts={{ demonstrated: 2, practice: 1, clarify: 0 }}
    />,
  );
  expect(html).toContain('下一步 · 查看复盘');
  expect(html).toContain('href="/projects/p/reviews/r"');
  expect(html).toContain('待练习 1');
  expect(html).not.toContain('已展现或已复测');
});

it('offers reupload and the original recording when transcription found no speech', () => {
  const html = renderToStaticMarkup(
    <NextStepCard
      projectId="p"
      step={{
        kind: 'session_task',
        interviewId: 'r',
        state: 'transcription_empty',
        uploaded: true,
        label: '未识别到发言',
        pending: false,
      }}
    />,
  );
  expect(html).toContain('未识别到发言');
  expect(html).toContain('href="/projects/p/recordings/new"');
  expect(html).toContain('重新上传录音');
  expect(html).toContain('href="/projects/p/recordings/r"');
  expect(html).not.toContain('校对转写');
});

it('returns to the plan when the learner explicitly finishes this report, never a newer one', () => {
  const card = (finishedReview: string) =>
    renderToStaticMarkup(
      <NextStepCard
        projectId="p"
        step={{ kind: 'view_review', reviewId: 'new', interviewAt: new Date() }}
        today={<span>练习建议</span>}
        finishedReview={finishedReview}
      />,
    );
  expect(card('old')).toContain('稍后再看');
  expect(card('old')).toContain('练习建议');
  expect(card('new')).toContain('练习建议');
  expect(card('new')).not.toContain('查看复盘');
});

it('renders ongoing interview resume banner as a slim bg-muted strip with a soft button so today keeps the only primary CTA', () => {
  const html = renderToStaticMarkup(
    <NextStepCard
      projectId="p"
      step={{ kind: 'continue_interview', interviewId: 'i1', retake: false }}
      focus="系统设计深挖"
      today={<button className="bg-primary">开始短课</button>}
    />,
  );
  expect(html).toContain('bg-muted');
  expect(html).toContain('继续回答');
  expect(html).toContain('bg-primary-soft');
  expect(html.match(/bg-primary(?![-])/g)).toHaveLength(1);
});
