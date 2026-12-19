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
  for (const suffix of ['', '/interviews', '/reviews', '/history', '/materials']) {
    expect(html).toContain('href="' + home + suffix + '"');
  }
  expect(html).not.toContain('#interview');
  expect(html).toContain('复盘与补强');
});
it.each([
  ['', '面试准备'],
  ['/lessons/new', '面试准备'],
  ['/interviews', '模拟面试'],
  ['/interviews/full', '模拟面试'],
  ['/interviews/retake', '复盘与补强'],
  ['/lessons/follow-up', '复盘与补强'],
  ['/compare/after', '复盘与补强'],
  ['/reviews/skipped', '复盘与补强'],
  ['/reviews', '复盘与补强'],
  ['/history', '练习记录'],
  ['/documents/resume', '项目资料'],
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
