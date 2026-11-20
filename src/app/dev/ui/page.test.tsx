import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import * as environment from '@/server/env';
import UiGalleryPage from './page';

afterEach(() => vi.restoreAllMocks());

it.each(['test', 'production'] as const)('returns a 404 for the gallery in %s', (mode) => {
  vi.spyOn(environment, 'getEnv').mockReturnValue(environment.parseEnv({ NODE_ENV: mode }));
  expect(() => UiGalleryPage()).toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
});
it('renders the three component groups with independent light and dark previews in development', () => {
  vi.spyOn(environment, 'getEnv').mockReturnValue(
    environment.parseEnv({ NODE_ENV: 'development' }),
  );
  const html = renderToStaticMarkup(UiGalleryPage());
  expect(html.match(/data-preview-theme="light"/g)).toHaveLength(3);
  expect(html.match(/data-preview-theme="dark"/g)).toHaveLength(3);
  for (const name of ['技能状态', '问题类型', '练习备注', '选择页面状态'])
    expect(html).toContain(name);
});
