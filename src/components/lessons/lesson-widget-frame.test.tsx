import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { extractWidgetConfig, widgetDocument } from '@/lib/lesson-widget';
import {
  sampleWidgetCues,
  sampleWidgetDescription,
  sampleWidgetHtml,
} from '@/lib/lesson-widget-sample';
import {
  LessonWidgetFrame,
  SandboxedFrame,
  subscribeColorSchemeChange,
} from './lesson-widget-frame';

const widget = {
  html: sampleWidgetHtml,
  config: extractWidgetConfig(sampleWidgetHtml)!,
  description: sampleWidgetDescription,
  cues: sampleWidgetCues,
  promptRef: 'tutor.lesson.widget@1#test',
  model: 'fake',
};

it('shows the static content until the widget reports ready', () => {
  const markup = renderToStaticMarkup(
    <LessonWidgetFrame
      widget={widget}
      cues={widget.cues}
      sentence={null}
      fallback={<svg aria-label="静态图示" />}
    />,
  );
  expect(markup).toContain('aria-label="静态图示"');
  expect(markup).toContain('互动演示加载中');
  // The document is built in the browser, where the theme is known.
  expect(markup).not.toContain('<iframe');
});

it('sandboxes the frame to scripts only and keeps a loading frame out of reach', () => {
  const srcDoc = widgetDocument(sampleWidgetHtml);
  const loading = renderToStaticMarkup(
    <SandboxedFrame title="分批" describedBy="d" srcDoc={srcDoc} height={null} />,
  );
  expect(loading).toContain('sandbox="allow-scripts"');
  expect(loading).not.toContain('allow-same-origin');
  expect(loading).toContain('aria-hidden="true"');
  expect(loading).toContain('tabindex="-1"');
  expect(loading).toContain('opacity-0');
  const ready = renderToStaticMarkup(
    <SandboxedFrame title="分批" describedBy="d" srcDoc={srcDoc} height={2000} />,
  );
  expect(ready).toContain('height:720px');
  expect(ready).not.toContain('aria-hidden="true"');
  expect(ready).toContain('title="分批"');
});

it('subscribes to OS prefers-color-scheme changes and cleans up on unmount', () => {
  const listeners = new Set<() => void>();
  const addEventListener = vi.fn((event: string, cb: () => void) => {
    if (event === 'change') listeners.add(cb);
  });
  const removeEventListener = vi.fn((event: string, cb: () => void) => {
    if (event === 'change') listeners.delete(cb);
  });
  const matchMedia = vi.fn(() => ({ addEventListener, removeEventListener }));
  vi.stubGlobal('window', { matchMedia });
  try {
    const onChange = vi.fn();
    const unsubscribe = subscribeColorSchemeChange(onChange);
    expect(matchMedia).toHaveBeenCalledWith('(prefers-color-scheme: dark)');
    expect(addEventListener).toHaveBeenCalledWith('change', onChange);
    for (const cb of listeners) cb();
    expect(onChange).toHaveBeenCalledTimes(1);
    unsubscribe();
    expect(removeEventListener).toHaveBeenCalledWith('change', onChange);
  } finally {
    vi.unstubAllGlobals();
  }
});
