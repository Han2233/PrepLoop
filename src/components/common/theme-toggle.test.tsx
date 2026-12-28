import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  THEME_STORAGE_KEY,
  ThemeToggle,
  applyThemePreference,
  nextThemePreference,
  parseThemePreference,
  readThemePreference,
  setThemePreference,
} from './theme-toggle';

function stubBrowserEnv() {
  const store = new Map<string, string>();
  const dataset: Record<string, string | undefined> = {};
  const listeners = new Map<string, Set<EventListener>>();

  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => {
        store.clear();
      },
    },
    addEventListener: (type: string, fn: EventListener) => {
      const set = listeners.get(type) ?? new Set<EventListener>();
      set.add(fn);
      listeners.set(type, set);
    },
    removeEventListener: (type: string, fn: EventListener) => {
      listeners.get(type)?.delete(fn);
    },
  });

  vi.stubGlobal('document', {
    documentElement: { dataset },
  });

  return { store, dataset };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ThemeToggle', () => {
  it('parses and cycles theme preferences deterministically', () => {
    expect(parseThemePreference(null)).toBe('system');
    expect(parseThemePreference('unknown')).toBe('system');
    expect(parseThemePreference('light')).toBe('light');
    expect(parseThemePreference('dark')).toBe('dark');

    expect(nextThemePreference('system')).toBe('light');
    expect(nextThemePreference('light')).toBe('dark');
    expect(nextThemePreference('dark')).toBe('system');
  });

  it('renders an accessible SSR toggle button defaulting to system theme', () => {
    const html = renderToStaticMarkup(<ThemeToggle />);
    expect(html).toContain('type="button"');
    expect(html).toContain('data-theme-preference="system"');
    expect(html).toContain('aria-label="主题：跟随系统（点击切换为浅色）"');
    expect(html).toContain('title="主题：跟随系统（点击切换为浅色）"');
  });

  it('persists light/dark preferences to localStorage and syncs documentElement.dataset.theme', () => {
    const { store, dataset } = stubBrowserEnv();

    expect(readThemePreference()).toBe('system');
    expect(dataset.theme).toBeUndefined();

    // system -> light
    setThemePreference('light');
    expect(store.get(THEME_STORAGE_KEY)).toBe('light');
    expect(dataset.theme).toBe('light');
    expect(readThemePreference()).toBe('light');

    // light -> dark
    setThemePreference('dark');
    expect(store.get(THEME_STORAGE_KEY)).toBe('dark');
    expect(dataset.theme).toBe('dark');
    expect(readThemePreference()).toBe('dark');

    // dark -> system (clears storage and removes data-theme)
    setThemePreference('system');
    expect(store.has(THEME_STORAGE_KEY)).toBe(false);
    expect(dataset.theme).toBeUndefined();
    expect(readThemePreference()).toBe('system');
  });

  it('applies persisted preference directly via applyThemePreference', () => {
    const { store, dataset } = stubBrowserEnv();

    store.set(THEME_STORAGE_KEY, 'dark');
    expect(readThemePreference()).toBe('dark');
    applyThemePreference(readThemePreference());
    expect(dataset.theme).toBe('dark');

    applyThemePreference('light');
    expect(dataset.theme).toBe('light');

    applyThemePreference('system');
    expect(dataset.theme).toBeUndefined();
  });
});
