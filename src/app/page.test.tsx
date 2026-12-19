import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import Home from './page';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('@/server/next/auth', () => ({ getOwnerContext: async () => null }));

it('offers an immediate sample question while retaining the lesson and personal intake', async () => {
  const markup = renderToStaticMarkup(await Home());
  expect(markup).toContain('先试一道后端题');
  expect(markup).toContain('href="/demo?step=question"');
  expect(markup).toContain('href="/demo"');
  expect(markup.indexOf('试答并看反馈')).toBeLessThan(markup.indexOf('面试准备目标'));
});
