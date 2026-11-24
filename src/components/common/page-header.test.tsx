import { renderToStaticMarkup as render } from 'react-dom/server';
import { expect, it } from 'vitest';
import { PageHeader } from './page-header';

it('renders one page heading with context above it and actions beside it', () => {
  const html = render(
    <PageHeader
      eyebrow="示例项目"
      title="面试复盘"
      description="逐题查看反馈"
      meta={<span>转写第 2 版</span>}
      actions={<button type="button">本场面试</button>}
    />,
  );
  expect(html.match(/<h1/g)).toHaveLength(1);
  expect(html.indexOf('示例项目')).toBeLessThan(html.indexOf('<h1'));
  for (const text of ['面试复盘', '逐题查看反馈', '转写第 2 版', '本场面试'])
    expect(html).toContain(text);
});

it('omits empty slots and lets previews use a section heading', () => {
  const html = render(<PageHeader as="h2" title="组件展示" />);
  expect(html).not.toContain('<h1');
  expect(html).toContain('<h2');
  expect(html).not.toContain('<p');
});
