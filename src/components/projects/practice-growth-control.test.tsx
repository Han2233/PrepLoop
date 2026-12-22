import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { PracticeGrowthControl } from './practice-growth-control';

it('prevents another submission while a batch runs', () => {
  const html = renderToStaticMarkup(
    <PracticeGrowthControl growth={{ status: 'pending', added: 0 }} action={async () => ({})} />,
  );
  expect(html).toContain('正在补题…');
  expect(html).toMatch(/<button[^>]* disabled=""/);
});

it('offers retry after failure, and reports a successful empty batch separately', () => {
  const action = async () => ({});
  const failed = renderToStaticMarkup(
    <PracticeGrowthControl growth={{ status: 'failed', added: 0 }} action={action} />,
  );
  const empty = renderToStaticMarkup(
    <PracticeGrowthControl growth={{ status: 'ready', added: 0 }} action={action} />,
  );
  expect(failed).toContain('重试补题');
  expect(failed).not.toMatch(/<button[^>]* disabled=""/);
  expect(empty).toContain('本次暂无新题');
});
