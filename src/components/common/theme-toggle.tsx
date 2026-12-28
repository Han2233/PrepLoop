'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useEffect, useSyncExternalStore } from 'react';
import { cn } from '@/lib/utils';

export const THEME_STORAGE_KEY = 'preploop-theme';

export type ThemePreference = 'system' | 'light' | 'dark';

const themeOrder: readonly ThemePreference[] = ['system', 'light', 'dark'];

const themeMeta: Readonly<Record<ThemePreference, { label: string; icon: typeof Monitor }>> = {
  system: { label: '跟随系统', icon: Monitor },
  light: { label: '浅色', icon: Sun },
  dark: { label: '深色', icon: Moon },
};

const listeners = new Set<() => void>();

function notifyListeners() {
  for (const listener of listeners) {
    listener();
  }
}

export function parseThemePreference(raw: string | null | undefined): ThemePreference {
  if (raw === 'light' || raw === 'dark') return raw;
  return 'system';
}

export function nextThemePreference(current: ThemePreference): ThemePreference {
  const index = themeOrder.indexOf(current);
  return themeOrder[(index + 1) % themeOrder.length] ?? 'system';
}

export function readThemePreference(): ThemePreference {
  if (typeof window === 'undefined') return 'system';
  try {
    return parseThemePreference(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'system';
  }
}

export function applyThemePreference(preference: ThemePreference): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (preference === 'system') {
    delete root.dataset.theme;
  } else {
    root.dataset.theme = preference;
  }
}

export function setThemePreference(preference: ThemePreference): void {
  if (typeof window !== 'undefined') {
    try {
      if (preference === 'system') {
        window.localStorage.removeItem(THEME_STORAGE_KEY);
      } else {
        window.localStorage.setItem(THEME_STORAGE_KEY, preference);
      }
    } catch {
      // Ignore storage write errors in restricted browsing modes.
    }
  }
  applyThemePreference(preference);
  notifyListeners();
}

function subscribe(callback: () => void) {
  listeners.add(callback);
  if (typeof window === 'undefined') {
    return () => {
      listeners.delete(callback);
    };
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== THEME_STORAGE_KEY) return;
    applyThemePreference(readThemePreference());
    callback();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(callback);
    window.removeEventListener('storage', onStorage);
  };
}

export function ThemeToggle({ className }: { className?: string }) {
  const preference = useSyncExternalStore<ThemePreference>(
    subscribe,
    readThemePreference,
    () => 'system',
  );

  useEffect(() => {
    applyThemePreference(preference);
  }, [preference]);

  const current = themeMeta[preference];
  const next = nextThemePreference(preference);
  const nextLabel = themeMeta[next].label;
  const Icon = current.icon;
  const label = `主题：${current.label}（点击切换为${nextLabel}）`;

  return (
    <button
      type="button"
      onClick={() => setThemePreference(next)}
      aria-label={label}
      title={label}
      data-theme-preference={preference}
      className={cn(
        'text-muted-foreground hover:bg-muted hover:text-foreground inline-flex size-9 shrink-0 items-center justify-center rounded-full transition-colors',
        className,
      )}
    >
      <Icon aria-hidden className="size-4" />
    </button>
  );
}
