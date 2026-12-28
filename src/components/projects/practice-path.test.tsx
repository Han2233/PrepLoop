import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { PracticePath } from './practice-path';

const { location } = vi.hoisted(() => ({ location: { path: '' } }));
vi.mock('next/navigation', () => ({ usePathname: () => location.path }));

const home = '/projects/p';
function render(path: string) {
  location.path = home + path;
  return renderToStaticMarkup(
    <PracticePath
      home={home}
      title="后端开发"
      remediationLessons={['follow-up']}
      retakeIds={['retake']}
    />,
  );
}
it('exposes stable project pages before the first answer, without depending on scroll targets', () => {
  const html = render('');
  for (const suffix of ['', '/interviews', '/reviews', '/skills', '/materials', '/history']) {
    expect(html).toContain('href="' + home + suffix + '"');
  }
  expect(html).not.toContain('#interview');
  expect(html).toContain('今日备战');
  expect(html).toContain('开始实战');
  expect(html).toContain('复盘过关');
  expect(html).toContain('技能地图');
  expect(html).toContain('项目资料');
  expect(html).toContain('活动记录');
});
it.each([
  ['', '今日备战'],
  ['/lessons/new', '今日备战'],
  ['/interviews', '开始实战'],
  ['/interviews/full', '开始实战'],
  ['/interviews/retake', '复盘过关'],
  ['/lessons/follow-up', '复盘过关'],
  ['/compare/after', '复盘过关'],
  ['/reviews/skipped', '复盘过关'],
  ['/reviews', '复盘过关'],
  ['/skills', '技能地图'],
  ['/skills/backend.cache', '技能地图'],
  ['/history', '活动记录'],
  ['/documents/resume', '项目资料'],
  ['/materials', '项目资料'],
])(
  'highlights the current section on %s and never guesses a report or question anchor',
  (path, label) => {
    const html = render(path);
    const active = html.match(/<a [^>]*aria-current="page"[^>]*>.*?<\/a>/g);
    expect(active).toHaveLength(1);
    expect(active![0]).toContain(label);
    expect(html).toContain('href="/projects/p/reviews"');
    expect(html).not.toContain('#practice-again');
  },
);
