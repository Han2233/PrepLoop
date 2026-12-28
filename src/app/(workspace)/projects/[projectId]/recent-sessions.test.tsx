import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { RecentSessions } from './recent-sessions';

const date = (day: number) => new Date(Date.UTC(2026, 11, day));
const session = {
  id: 'i',
  projectId: 'p',
  source: 'mock',
  status: 'completed',
  reviewId: 'r',
  startedAt: date(3),
};

it('shows only the three latest activities across lessons and interviews', () => {
  const html = renderToStaticMarkup(
    <RecentSessions
      projectId="p"
      sessions={[session, { ...session, id: 'old', focus: '旧记录', startedAt: date(1) }]}
      courses={[
        {
          id: 'read',
          title: '补偿短课',
          createdAt: date(1),
          progressAt: date(4),
          completedAt: null,
          openingPosition: { step: 2, total: 3, stepId: 'resume', finished: false },
        },
        {
          id: 'new',
          title: '新短课',
          createdAt: date(2),
          progressAt: null,
          completedAt: null,
          openingPosition: null,
        },
      ]}
    />,
  );
  expect(html.indexOf('补偿短课')).toBeLessThan(html.indexOf('模拟面试'));
  expect(html.indexOf('模拟面试')).toBeLessThan(html.indexOf('新短课'));
  expect(html).not.toContain('旧记录');
  expect(html).toContain('/projects/p/lessons/read?step=resume');
  expect(html).toContain('/projects/p/reviews/r');
  expect(html).toContain('href="/learning"');
  expect(html).toContain('href="/interviews"');
});

it('distinguishes empty and failed recordings and opens their respective recording pages', () => {
  const upload = { ...session, source: 'upload', reviewId: null };
  const html = renderToStaticMarkup(
    <RecentSessions
      projectId="p"
      courses={[]}
      sessions={[
        { ...upload, id: 'empty', emptyTranscription: true },
        { ...upload, id: 'failed', transcriptionStatus: 'failed' },
        { ...session, id: 'review-failed', reviewId: null, reviewStatus: 'failed' },
      ]}
    />,
  );
  expect(html).toContain('未识别到发言');
  expect(html).toContain('转写未完成');
  expect(html).toContain('复盘未完成');
  expect(html).toContain('/projects/p/recordings/empty');
  expect(html).toContain('/projects/p/recordings/failed');
  expect(html).toContain('/projects/p/interviews/review-failed');
});

it('keeps both history destinations reachable in the empty state', () => {
  const html = renderToStaticMarkup(<RecentSessions projectId="p" courses={[]} sessions={[]} />);
  expect(html).toContain('还没有练习记录');
  expect(html).toContain('href="/interviews"');
  expect(html).toContain('href="/learning"');
});

it('shows complete project history and filters recordings without exposing other sessions', () => {
  const records = [
    { ...session, id: 'upload', focus: '外部录音', source: 'upload' },
    ...[1, 2, 3, 4].map((i) => ({ ...session, id: String(i), focus: '模拟场次' + i })),
  ];
  const complete = renderToStaticMarkup(
    <RecentSessions projectId="p" sessions={records} courses={[]} history="all" />,
  );
  expect(complete).toContain('模拟场次4');
  const filtered = renderToStaticMarkup(
    <RecentSessions projectId="p" sessions={records} courses={[]} history="recordings" />,
  );
  expect(filtered).toContain('外部录音');
  expect(filtered).not.toContain('模拟场次');
});

it('shows a clear CTA back to project practice when history is empty', () => {
  const emptyAll = renderToStaticMarkup(
    <RecentSessions projectId="p" sessions={[]} courses={[]} history="all" />,
  );
  expect(emptyAll).toContain('还没有练习记录');
  expect(emptyAll).toContain('href="/projects/p"');
  expect(emptyAll).toContain('去今日备战');

  const emptyFilter = renderToStaticMarkup(
    <RecentSessions projectId="p" sessions={[session]} courses={[]} history="recordings" />,
  );
  expect(emptyFilter).toContain('还没有这类记录');
  expect(emptyFilter).toContain('href="/projects/p"');
  expect(emptyFilter).toContain('href="/projects/p/history"');
});
