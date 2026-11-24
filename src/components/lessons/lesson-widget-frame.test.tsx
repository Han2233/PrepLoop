import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { extractWidgetConfig, widgetDocument } from '@/lib/lesson-widget';
import {
  sampleWidgetCues,
  sampleWidgetDescription,
  sampleWidgetHtml,
} from '@/lib/lesson-widget-sample';
import { LessonWidgetFrame, SandboxedFrame } from './lesson-widget-frame';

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
