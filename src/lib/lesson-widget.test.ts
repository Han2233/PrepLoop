import { describe, expect, it } from 'vitest';
import {
  extractWidgetConfig,
  initialWidgetFrame,
  usableCues,
  widgetCommands,
  widgetCsp,
  widgetDocument,
  widgetFrameReducer,
  widgetMessageSchema,
  widgetSandbox,
  type WidgetCue,
} from './lesson-widget';
import { sampleWidgetHtml } from './lesson-widget-sample';

const cues: (WidgetCue | null)[] = [
  { action: 'highlight', target: 'slider' },
  { action: 'reveal', target: 'result' },
  null,
  { action: 'setState', state: { batch: 6 } },
];

describe('widgetCommands', () => {
  it('resets and conceals revealed targets when narration starts', () => {
    expect(widgetCommands(cues, null, 0)).toEqual([
      { type: 'reset' },
      { type: 'clearMarks' },
      { type: 'conceal', targets: ['result'] },
      { type: 'highlight', target: 'slider' },
    ]);
  });

  it('adds only the next cue while sentences play in order, keeping what the learner changed', () => {
    expect(widgetCommands(cues, 0, 1)).toEqual([
      { type: 'clearMarks' },
      { type: 'reveal', target: 'result' },
      { type: 'highlight', target: 'result' },
    ]);
    expect(widgetCommands(cues, 1, 2)).toEqual([{ type: 'clearMarks' }]);
    expect(widgetCommands(cues, 2, 2)).toEqual([]);
  });

  it('replays every earlier cue after a reset when jumping or replaying', () => {
    const jumped = widgetCommands(cues, 0, 3);
    expect(jumped).toEqual([
      { type: 'reset' },
      { type: 'clearMarks' },
      { type: 'conceal', targets: ['result'] },
      { type: 'reveal', target: 'result' },
      { type: 'setState', state: { batch: 6 } },
    ]);
    // Going back gives the same picture as playing up to that sentence from the start.
    expect(widgetCommands(cues, 3, 1)).toEqual(widgetCommands(cues, null, 1));
  });

  it('uncovers everything when narration stops', () => {
    expect(widgetCommands(cues, 2, null)).toEqual([{ type: 'clearMarks' }, { type: 'revealAll' }]);
    expect(widgetCommands(cues, null, null)).toEqual([]);
  });
});

describe('usableCues', () => {
  const config = extractWidgetConfig(sampleWidgetHtml)!;

  it('keeps cues on declared targets and state keys and drops the rest', () => {
    expect(
      usableCues(
        config,
        [
          { action: 'highlight', target: 'batch-slider' },
          { action: 'reveal', target: 'nowhere' },
          { action: 'setState', state: { batch: 6 } },
          { action: 'setState', state: { batch: '6' } },
          { action: 'setState', state: { other: 1 } },
          { action: 'laser', target: 'batch-slider' },
          null,
        ],
        10,
      ),
    ).toEqual([
      { action: 'highlight', target: 'batch-slider' },
      null,
      { action: 'setState', state: { batch: 6 } },
      null,
      null,
      null,
      null,
    ]);
  });

  it('keeps at most one cue per narration sentence', () => {
    expect(usableCues(config, [null, null, null], 2)).toHaveLength(2);
  });
});

describe('extractWidgetConfig', () => {
  it('reads the embedded configuration of the sample widget', () => {
    expect(extractWidgetConfig(sampleWidgetHtml)).toMatchObject({
      type: 'simulation',
      state: { batch: 5 },
      targets: [{ id: 'batch-slider' }, { id: 'batches-display' }, { id: 'last-batch' }],
    });
  });

  it('rejects a missing, repeated, mistyped or malformed configuration', () => {
    const block = /<script type="application\/json" id="widget-config">[\s\S]*?<\/script>/;
    const config = sampleWidgetHtml.match(block)![0];
    expect(extractWidgetConfig(sampleWidgetHtml.replace(block, ''))).toBeNull();
    expect(extractWidgetConfig(sampleWidgetHtml.replace(block, config + config))).toBeNull();
    expect(
      extractWidgetConfig(sampleWidgetHtml.replace('type="application/json"', 'type="text/plain"')),
    ).toBeNull();
    expect(extractWidgetConfig(sampleWidgetHtml.replace('"state":{', '"state":['))).toBeNull();
  });
});

describe('frame isolation', () => {
  it('runs widgets with scripts only and a policy without network or external resources', () => {
    expect(widgetSandbox).toBe('allow-scripts');
    expect(widgetSandbox).not.toContain('allow-same-origin');
    expect(widgetCsp).toContain("default-src 'none'");
    expect(widgetCsp).toContain("connect-src 'none'");
    expect(widgetCsp).toContain("form-action 'none'");
    expect(widgetCsp).not.toMatch(/https?:|\*/);
  });

  it('puts the policy, theme and runtime ahead of the widget markup', () => {
    const doc = widgetDocument(sampleWidgetHtml, {
      primary: 'rgb(79 70 229)',
      card: 'white"><script>',
    });
    const policy = doc.indexOf('Content-Security-Policy');
    expect(policy).toBeGreaterThan(-1);
    expect(policy).toBeLessThan(doc.indexOf('<script>'));
    expect(doc.indexOf('window.PrepLoop')).toBeLessThan(doc.indexOf('widget-config'));
    expect(doc).toContain('--primary:rgb(79 70 229);');
    // Theme values cannot close the style element or open new markup.
    expect(doc).toContain('--card:whitescript;');
    // Runtime accepts live theme updates when the OS color scheme changes.
    expect(doc).toContain("case 'theme':");
  });
});

describe('widgetFrameReducer', () => {
  const ready = {
    channel: 'preploop-widget' as const,
    type: 'ready' as const,
    summary: '每批 5 项时分 5 批。',
    state: { batch: 5 },
    height: 240,
  };

  it('shows the widget once it reports ready and tracks what it shows', () => {
    const shown = widgetFrameReducer(initialWidgetFrame, ready);
    expect(shown).toEqual({ status: 'ready', height: 240, summary: '每批 5 项时分 5 批。' });
    expect(
      widgetFrameReducer(shown, { ...ready, type: 'state', summary: '每批 6 项时分 4 批。' })
        .summary,
    ).toBe('每批 6 项时分 4 批。');
  });

  it('falls back to static content when the widget stays silent or fails, and stays there', () => {
    const silent = widgetFrameReducer(initialWidgetFrame, { type: 'timeout' });
    expect(silent.status).toBe('fallback');
    expect(widgetFrameReducer(silent, ready).status).toBe('fallback');
    const failed = widgetFrameReducer(widgetFrameReducer(initialWidgetFrame, ready), {
      channel: 'preploop-widget',
      type: 'error',
      message: 'blank',
    });
    expect(failed.status).toBe('fallback');
    // A late timeout does not undo a widget that is already showing.
    expect(
      widgetFrameReducer(widgetFrameReducer(initialWidgetFrame, ready), { type: 'timeout' }).status,
    ).toBe('ready');
  });

  it('accepts only well-formed widget messages', () => {
    expect(widgetMessageSchema.safeParse(ready).success).toBe(true);
    expect(widgetMessageSchema.safeParse({ ...ready, channel: 'other' }).success).toBe(false);
    expect(widgetMessageSchema.safeParse({ ...ready, summary: 'x'.repeat(301) }).success).toBe(
      false,
    );
    expect(widgetMessageSchema.safeParse({ ...ready, navigate: '/' }).success).toBe(false);
  });
});
