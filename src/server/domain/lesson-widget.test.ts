import { describe, expect, it } from 'vitest';
import { sampleWidgetHtml } from '../../lib/lesson-widget-sample';
import { widgetHtmlLimit } from '../../lib/lesson-widget';
import { checkWidgetHtml } from './lesson-widget';

const withScript = (code: string) =>
  sampleWidgetHtml.replace('</body>', '<script>' + code + '</script></body>');

describe('checkWidgetHtml', () => {
  it('accepts the sample widget and returns its configuration', () => {
    const checked = checkWidgetHtml(sampleWidgetHtml);
    expect('config' in checked && checked.config.title).toBe('分批处理 24 项工作');
  });

  it('rejects external addresses and network access', () => {
    for (const html of [
      sampleWidgetHtml.replace('<body>', '<body><img src="https://example.com/a.png" alt="">'),
      sampleWidgetHtml.replace('<body>', '<body><p>见 http://example.com</p>'),
      sampleWidgetHtml.replace('<head>', '<head><link rel="stylesheet" href="x.css">'),
      sampleWidgetHtml.replace('<body>', '<body><img src="//cdn.example/a.png" alt="">'),
      sampleWidgetHtml.replace('<style>', '<style>@import "x.css";'),
      sampleWidgetHtml.replace('<style>', '<style>body{background:url(/a.png)}'),
      withScript('fetch("/api/projects")'),
      withScript('new WebSocket("wss://x")'),
      withScript('document.createElement("iframe")'),
    ])
      expect(checkWidgetHtml(html)).toEqual({ rejected: 'external' });
  });

  it('rejects leaving the page and forms', () => {
    for (const code of [
      'window.location.href = "/"',
      'location.assign("/")',
      'location = "/"',
      'window.open("/")',
      'top.location.reload()',
      'history.pushState({}, "", "/x")',
    ])
      expect(checkWidgetHtml(withScript(code))).toEqual({ rejected: 'navigation' });
    expect(
      checkWidgetHtml(sampleWidgetHtml.replace('<body>', '<body><form><input></form>')),
    ).toEqual({ rejected: 'form' });
    expect(checkWidgetHtml(withScript('document.forms[0].submit()'))).toEqual({
      rejected: 'form',
    });
  });

  it('rejects oversized documents, missing structure, configuration or bridge', () => {
    expect(
      checkWidgetHtml(
        sampleWidgetHtml.replace('</body>', '<!--' + 'x'.repeat(widgetHtmlLimit) + '--></body>'),
      ),
    ).toEqual({ rejected: 'too_long' });
    expect(checkWidgetHtml('<div>没有文档结构</div>')).toEqual({ rejected: 'structure' });
    expect(
      checkWidgetHtml(
        sampleWidgetHtml.replace(/<script type="application\/json"[\s\S]*?<\/script>/, ''),
      ),
    ).toEqual({ rejected: 'config', detail: 'no config block' });
    // Every declared target must exist in the page.
    expect(checkWidgetHtml(sampleWidgetHtml.replace('id="last-batch"', 'id="final"'))).toEqual({
      rejected: 'config',
      detail: 'targets not in page: last-batch',
    });
    expect(checkWidgetHtml(sampleWidgetHtml.replace('PrepLoop.register(', 'register('))).toEqual({
      rejected: 'contract',
    });
  });

  it('names the failing configuration field without quoting the widget', () => {
    expect(
      checkWidgetHtml(
        sampleWidgetHtml.replace('"label":"每批数量"', '"label":"' + '长'.repeat(31) + '"'),
      ),
    ).toEqual({ rejected: 'config', detail: 'targets.0.label: too_big' });
    expect(checkWidgetHtml(sampleWidgetHtml.replace('"state":{"batch":5}', '"state":5'))).toEqual({
      rejected: 'config',
      detail: 'state: invalid_type',
    });
    expect(checkWidgetHtml(sampleWidgetHtml.replace('{"type"', '{,"type"'))).toEqual({
      rejected: 'config',
      detail: 'config is not valid JSON',
    });
  });

  it('ignores keys a widget adds to its configuration for its own use', () => {
    const checked = checkWidgetHtml(
      sampleWidgetHtml.replace(
        '{"type":"simulation"',
        '{"steps":[{"text":"第一步"}],"type":"simulation"',
      ),
    );
    expect('config' in checked && Object.keys(checked.config)).toEqual([
      'type',
      'title',
      'state',
      'summary',
      'targets',
    ]);
  });

  it('rejects scripts that cannot run under the frame policy or do not compile', () => {
    expect(checkWidgetHtml(withScript('eval("1")'))).toEqual({ rejected: 'script' });
    expect(checkWidgetHtml(withScript('function broken( {'))).toEqual({ rejected: 'script' });
    expect(checkWidgetHtml(withScript('document.cookie'))).toEqual({ rejected: 'script' });
    expect(
      checkWidgetHtml(
        sampleWidgetHtml.replace('<script>\n(function', '<script type="module">\n(function'),
      ),
    ).toEqual({ rejected: 'script' });
  });

  it('does not mistake ordinary code or inline SVG for forbidden content', () => {
    for (const code of [
      'var frame = 2; if (1 < frame) { var location = 3; }',
      'let location = { x: 1 }; img.src = "data:image/png;base64,AAAA";',
      'document.createElementNS("http://www.w3.org/2000/svg", "rect")',
    ])
      expect('config' in checkWidgetHtml(withScript(code))).toBe(true);
    const svg = sampleWidgetHtml.replace(
      '<body>',
      '<body><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><use href="#dot"/></svg>',
    );
    expect('config' in checkWidgetHtml(svg)).toBe(true);
  });
});
