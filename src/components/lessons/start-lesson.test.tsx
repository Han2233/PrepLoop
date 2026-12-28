import { renderToStaticMarkup } from 'react-dom/server';
import type * as navigation from 'next/navigation';
import { expect, it, vi } from 'vitest';
import { StartLesson } from './start-lesson';

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof navigation>()),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

it('renders lesson launch actions with router integration and optional public lesson button', () => {
  const html = renderToStaticMarkup(
    <StartLesson
      projectId="00000000-0000-4000-8000-000000000001"
      source={{ kind: 'skill', skillId: 'backend.cache' }}
      primary
      hasPublic
    />,
  );
  expect(html).toContain('开始短课');
  expect(html).toContain('直接看已审通用课');
});
