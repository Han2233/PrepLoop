import { renderToStaticMarkup } from 'react-dom/server';
import type * as navigation from 'next/navigation';
import { afterEach, expect, it, vi } from 'vitest';
import * as environment from '@/server/env';
import UiGalleryPage from './page';

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof navigation>()),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

afterEach(() => vi.restoreAllMocks());

it.each(['test', 'production'] as const)('returns a 404 for the gallery in %s', (mode) => {
  vi.spyOn(environment, 'getEnv').mockReturnValue(environment.parseEnv({ NODE_ENV: mode }));
  expect(() => UiGalleryPage()).toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
});
it('renders the gallery groups in both themes and labels the fictional first answer in development', () => {
  vi.spyOn(environment, 'getEnv').mockReturnValue(
    environment.parseEnv({ NODE_ENV: 'development' }),
  );
  const html = renderToStaticMarkup(UiGalleryPage());
  for (const group of [
    '层级与页面标题',
    '技能状态与回答证据',
    '复盘反馈',
    '课程图示',
    '课堂舞台',
    '基础控件',
    '页面状态',
  ]) {
    expect(html).toContain('aria-label="' + group + ' · 浅色"');
    expect(html).toContain('aria-label="' + group + ' · 深色"');
  }
  expect(html.match(/虚构示例 · 首次回答/g)).toHaveLength(2);
  // The review page preview is one full-width copy with a theme switch.
  expect(html).toContain('aria-label="复盘页 · 浅色"');
  expect(html).toContain('aria-labelledby="review-actions-title"');
  expect(html).toContain('待跟进');
  expect(html).toContain('aria-label="选择主问题或追问"');
  expect(html).toContain('我把预约记录和名额更新放在同一个事务里');
  for (const name of ['技能状态', '问题类型', '练习备注', '选择页面状态'])
    expect(html).toContain(name);
});
