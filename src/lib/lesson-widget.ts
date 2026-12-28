import { z } from 'zod';

// Model-generated HTML widgets (O1-25, ADR-0026). Everything here is shared by the server, which
// checks and stores a widget, and the stage, which runs it in a sandboxed iframe.

/** Longest widget document accepted for storage; longer output falls back to the static step. */
export const widgetHtmlLimit = 48_000;
/** How long the stage waits for the widget to report it is ready before showing static content. */
export const widgetReadyTimeoutMs = 6000;
/** Scripts only: no same-origin access, forms, popups, top navigation or downloads. */
export const widgetSandbox = 'allow-scripts';
/**
 * No network and no external resources: scripts, styles, images and fonts must be inline or data
 * URIs. The policy is injected ahead of the widget's own markup, so it governs all of it.
 */
export const widgetCsp = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data:',
  'media-src data: blob:',
  "connect-src 'none'",
  "frame-src 'none'",
  "worker-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join('; ');
/** Theme variables the widget may use; the stage copies their current values into the frame. */
export const widgetThemeVariables = [
  'background',
  'foreground',
  'card',
  'muted',
  'muted-foreground',
  'border',
  'border-strong',
  'track',
  'primary',
  'primary-foreground',
  'primary-soft',
  'primary-soft-foreground',
  'status-gap',
  'status-demonstrated',
  'status-studied',
] as const;

const widgetKey = z.string().regex(/^[a-z][a-zA-Z0-9_-]{0,31}$/);
const stateValue = z.union([z.number().finite(), z.string().max(80), z.boolean()]);
const stateRecord = z
  .record(widgetKey, stateValue)
  .refine((state) => Object.keys(state).length <= 8, 'Use at most eight state values.');
export type WidgetStateValues = z.infer<typeof stateRecord>;

/** The configuration a widget embeds in `<script type="application/json" id="widget-config">`. */
// Keys the widget adds for its own use (a walkthrough's step data, say) are ignored, not rejected.
export const widgetConfigSchema = z
  .object({
    type: z.enum(['simulation', 'walkthrough']),
    title: z.string().trim().min(1).max(60),
    /** The state the widget shows on load and returns to on reset. */
    state: stateRecord.refine((state) => Object.keys(state).length > 0, 'Declare the state.'),
    /** That initial state in one sentence, for review, static fallback and classroom questions. */
    summary: z.string().trim().min(1).max(200),
    /** Elements the narration may reveal, highlight or annotate, by their `id`. */
    targets: z
      .array(z.object({ id: widgetKey, label: z.string().trim().min(1).max(30) }))
      .min(1)
      .max(12),
  })
  .refine(
    (config) => new Set(config.targets.map((t) => t.id)).size === config.targets.length,
    'Use distinct target ids.',
  );
export type WidgetConfig = z.infer<typeof widgetConfigSchema>;

/** What the stage does to the widget while one narration sentence plays. */
export const widgetCueSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('reveal'), target: widgetKey }),
  z.strictObject({ action: z.literal('highlight'), target: widgetKey }),
  z.strictObject({
    action: z.literal('annotate'),
    target: widgetKey,
    text: z.string().trim().min(1).max(40),
  }),
  z.strictObject({ action: z.literal('setState'), state: stateRecord }),
]);
export type WidgetCue = z.infer<typeof widgetCueSchema>;

/** A checked widget as stored on a lesson step, with the call that produced it (red line 5). */
export const lessonWidgetSchema = z.strictObject({
  html: z.string().min(1).max(widgetHtmlLimit),
  config: widgetConfigSchema,
  /** One sentence saying what the widget shows and how to use it; read aloud by screen readers. */
  description: z.string().trim().min(1).max(120),
  /** One cue (or none) per narration sentence of the step. */
  cues: z.array(widgetCueSchema.nullable()).max(12),
  promptRef: z.string().min(1).max(160),
  model: z.string().min(1).max(120),
});
export type LessonWidget = z.infer<typeof lessonWidgetSchema>;

/**
 * Keeps only cues the widget can act on: targets it declares and state keys whose values keep
 * their declared type. Anything else becomes null, so that sentence simply leaves the widget alone.
 */
export function usableCues(config: WidgetConfig, cues: readonly unknown[], sentences: number) {
  const targets = new Set(config.targets.map((t) => t.id));
  return cues.slice(0, sentences).map((raw): WidgetCue | null => {
    const cue = widgetCueSchema.safeParse(raw);
    if (!cue.success) return null;
    if (cue.data.action !== 'setState') return targets.has(cue.data.target) ? cue.data : null;
    const entries = Object.entries(cue.data.state);
    const fits = entries.every(
      ([key, value]) =>
        Object.hasOwn(config.state, key) && typeof config.state[key] === typeof value,
    );
    return entries.length && fits ? cue.data : null;
  });
}

export type WidgetCommand =
  | { type: 'reset' }
  | { type: 'conceal'; targets: string[] }
  | { type: 'reveal'; target: string }
  | { type: 'revealAll' }
  | { type: 'highlight'; target: string }
  | { type: 'annotate'; target: string; text: string }
  | { type: 'clearMarks' }
  | { type: 'setState'; state: WidgetStateValues };

function play(cue: WidgetCue | null | undefined, current: boolean): WidgetCommand[] {
  if (!cue) return [];
  switch (cue.action) {
    case 'reveal':
      return current
        ? [
            { type: 'reveal', target: cue.target },
            { type: 'highlight', target: cue.target },
          ]
        : [{ type: 'reveal', target: cue.target }];
    case 'setState':
      return [{ type: 'setState', state: cue.state }];
    case 'highlight':
      return current ? [{ type: 'highlight', target: cue.target }] : [];
    case 'annotate':
      return current ? [{ type: 'annotate', target: cue.target, text: cue.text }] : [];
  }
}

/**
 * Commands that take the widget from what sentence `from` showed to what sentence `to` shows
 * (null: narration not running). The next sentence only adds its own cue, so whatever the learner
 * changed meanwhile stays; starting or jumping resets the widget and replays every earlier cue, so
 * the picture depends only on the sentence. Stopping uncovers everything (ADR-0018).
 */
export function widgetCommands(
  cues: readonly (WidgetCue | null)[],
  from: number | null,
  to: number | null,
): WidgetCommand[] {
  if (to === from) return [];
  if (to === null) return [{ type: 'clearMarks' }, { type: 'revealAll' }];
  if (from !== null && to === from + 1) return [{ type: 'clearMarks' }, ...play(cues[to], true)];
  const concealed = [
    ...new Set(cues.flatMap((cue) => (cue?.action === 'reveal' ? [cue.target] : []))),
  ];
  return [
    { type: 'reset' },
    { type: 'clearMarks' },
    ...(concealed.length ? [{ type: 'conceal' as const, targets: concealed }] : []),
    ...cues.slice(0, to).flatMap((cue) => play(cue, false)),
    ...play(cues[to], true),
  ];
}

/** Messages a widget may send; anything else, or from another window, is ignored. */
export const widgetMessageSchema = z.discriminatedUnion('type', [
  z.strictObject({
    channel: z.literal('preploop-widget'),
    type: z.enum(['ready', 'state']),
    summary: z.string().max(300),
    state: z.record(z.string().max(32), stateValue),
    height: z.number().finite().min(0).max(20000),
  }),
  z.strictObject({
    channel: z.literal('preploop-widget'),
    type: z.literal('size'),
    height: z.number().finite().min(0).max(20000),
  }),
  z.strictObject({
    channel: z.literal('preploop-widget'),
    type: z.literal('error'),
    message: z.string().max(200),
  }),
]);
export type WidgetMessage = z.infer<typeof widgetMessageSchema>;

export type WidgetFrameState = {
  status: 'loading' | 'ready' | 'fallback';
  height: number;
  /** The widget's latest description of what it shows, for classroom questions. */
  summary: string | null;
};
export type WidgetFrameEvent = WidgetMessage | { type: 'timeout' };

export const initialWidgetFrame: WidgetFrameState = { status: 'loading', height: 0, summary: null };

/** Ready, error and timeout handling for the frame. Falling back is final for this mount. */
export function widgetFrameReducer(
  state: WidgetFrameState,
  event: WidgetFrameEvent,
): WidgetFrameState {
  if (state.status === 'fallback') return state;
  switch (event.type) {
    case 'timeout':
      return state.status === 'loading' ? { ...state, status: 'fallback' } : state;
    case 'error':
      return { ...state, status: 'fallback' };
    case 'size':
      return { ...state, height: event.height };
    case 'ready':
      return { status: 'ready', height: event.height, summary: event.summary || null };
    case 'state':
      return state.status === 'ready'
        ? { ...state, height: event.height, summary: event.summary || state.summary }
        : state;
  }
}

// Runs inside the frame before the widget's own scripts: an in-memory storage shim (sandboxed
// storage access throws), error capture, the PrepLoop bridge and the stage's marking commands.
const runtime = `(function () {
  function memory() {
    var data = {};
    return {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
      setItem: function (k, v) { data[k] = String(v); },
      removeItem: function (k) { delete data[k]; },
      clear: function () { data = {}; },
      key: function (i) { return Object.keys(data)[i] || null; },
      get length() { return Object.keys(data).length; }
    };
  }
  try { Object.defineProperty(window, 'localStorage', { value: memory(), configurable: true }); } catch (e) {}
  try { Object.defineProperty(window, 'sessionStorage', { value: memory(), configurable: true }); } catch (e) {}
  function post(message) {
    message.channel = 'preploop-widget';
    try { parent.postMessage(message, '*'); } catch (e) {}
  }
  function height() { return document.body ? Math.ceil(document.body.getBoundingClientRect().height) : 0; }
  window.addEventListener('error', function (event) {
    post({ type: 'error', message: String((event && event.message) || 'error').slice(0, 200) });
  });
  window.addEventListener('unhandledrejection', function () {
    post({ type: 'error', message: 'unhandled rejection' });
  });
  var api = null;
  function snapshot() {
    try {
      var s = api && typeof api.state === 'function' ? api.state() : null;
      var values = {};
      if (s && s.values && typeof s.values === 'object') {
        Object.keys(s.values).slice(0, 8).forEach(function (k) {
          var v = s.values[k];
          if (typeof v === 'number' ? isFinite(v) : typeof v === 'boolean' || typeof v === 'string')
            values[String(k).slice(0, 32)] = typeof v === 'string' ? v.slice(0, 80) : v;
        });
      }
      return { summary: s && s.summary ? String(s.summary).slice(0, 300) : '', state: values };
    } catch (e) {
      return { summary: '', state: {} };
    }
  }
  function report(type) {
    var s = snapshot();
    post({ type: type, summary: s.summary, state: s.state, height: height() });
  }
  function el(id) { return typeof id === 'string' ? document.getElementById(id) : null; }
  function clearMarks() {
    Array.prototype.forEach.call(document.querySelectorAll('.pl-highlight'), function (n) { n.classList.remove('pl-highlight'); });
    Array.prototype.forEach.call(document.querySelectorAll('.pl-note'), function (n) { n.remove(); });
  }
  window.PrepLoop = {
    register: function (handlers) {
      api = handlers || {};
      // A timer, not an animation frame: browsers pause frames for offscreen cross-origin frames.
      setTimeout(function () {
        var box = document.body ? document.body.getBoundingClientRect() : null;
        if (!box || box.height < 24 || box.width < 24) post({ type: 'error', message: 'blank' });
        else report('ready');
      }, 30);
    },
    changed: function () { report('state'); }
  };
  window.addEventListener('message', function (event) {
    if (event.source !== parent) return;
    var m = event.data;
    if (!m || m.channel !== 'preploop-stage') return;
    try {
      switch (m.type) {
        case 'reset':
          clearMarks();
          if (api && typeof api.reset === 'function') api.reset();
          report('state');
          break;
        case 'conceal':
          (m.targets || []).forEach(function (id) { var n = el(id); if (n) n.classList.add('pl-concealed'); });
          break;
        case 'reveal':
          var shown = el(m.target);
          if (shown) shown.classList.remove('pl-concealed');
          break;
        case 'revealAll':
          Array.prototype.forEach.call(document.querySelectorAll('.pl-concealed'), function (n) { n.classList.remove('pl-concealed'); });
          break;
        case 'highlight':
          var lit = el(m.target);
          if (lit) lit.classList.add('pl-highlight');
          break;
        case 'annotate':
          var at = el(m.target);
          if (at) {
            var note = document.createElement('div');
            note.className = 'pl-note';
            note.setAttribute('role', 'note');
            note.textContent = String(m.text || '').slice(0, 40);
            at.insertAdjacentElement('afterend', note);
          }
          break;
        case 'clearMarks':
          clearMarks();
          break;
        case 'setState':
          if (api && typeof api.setState === 'function') api.setState(m.state || {});
          report('state');
          break;
        case 'theme':
          if (m.theme && typeof m.theme === 'object') {
            Object.keys(m.theme).forEach(function (k) {
              if (/^[a-z0-9-]+$/.test(k) && typeof m.theme[k] === 'string') {
                document.documentElement.style.setProperty('--' + k, m.theme[k]);
              }
            });
          }
          if (typeof m.font === 'string' && document.body) document.body.style.fontFamily = m.font;
          break;
      }
    } catch (e) {
      post({ type: 'error', message: String((e && e.message) || 'command failed').slice(0, 200) });
    }
  });
  document.addEventListener('DOMContentLoaded', function () {
    if (typeof ResizeObserver !== 'function' || !document.body) return;
    var last = 0;
    new ResizeObserver(function () {
      var h = height();
      if (Math.abs(h - last) > 2) { last = h; post({ type: 'size', height: h }); }
    }).observe(document.body);
  });
})();`;

const marks =
  '.pl-concealed{visibility:hidden!important}' +
  '.pl-highlight{outline:3px solid var(--primary);outline-offset:3px;border-radius:6px}' +
  '.pl-note{margin:4px 0;padding:4px 8px;border-radius:6px;background:var(--primary-soft);' +
  'color:var(--primary-soft-foreground);font-size:13px;line-height:1.4}';

/** Escapes text placed inside a `<style>` element or an attribute. */
function cssValue(value: string) {
  return value.replace(/[<>"'\\]/g, '');
}

/**
 * The document the frame loads: the content security policy first, then the theme, marking styles
 * and runtime, then the widget's own markup (its own doctype and head tags are folded in by the
 * HTML parser and stay subject to the policy).
 */
export function widgetDocument(
  html: string,
  theme: Partial<Record<(typeof widgetThemeVariables)[number], string>> = {},
  fontFamily?: string,
) {
  const variables = widgetThemeVariables
    .flatMap((name) => (theme[name] ? ['--' + name + ':' + cssValue(theme[name]) + ';'] : []))
    .join('');
  const font = fontFamily ? 'font-family:' + cssValue(fontFamily) + ';' : '';
  return (
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="' +
    widgetCsp +
    '">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<style>:root{' +
    variables +
    'color-scheme:light dark}body{margin:0;background:var(--card);color:var(--foreground);' +
    font +
    '}' +
    marks +
    '</style><script>' +
    runtime +
    '</script>' +
    html
  );
}

/**
 * The widget's embedded configuration, or a short description of what is wrong with it. The
 * problem names fields and issue codes only, never content, so a checkpoint can keep it.
 */
export function readWidgetConfig(html: string): { config: WidgetConfig } | { problem: string } {
  const blocks = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)].filter(
    ([, attributes]) => /\bid\s*=\s*["']?widget-config["'\s>]/i.test(attributes + '>'),
  );
  if (blocks.length !== 1)
    return { problem: blocks.length ? 'several config blocks' : 'no config block' };
  const [, attributes, body] = blocks[0]!;
  if (!/\btype\s*=\s*["']?application\/json/i.test(attributes!))
    return { problem: 'config block is not application/json' };
  let json: unknown;
  try {
    json = JSON.parse(body!);
  } catch {
    return { problem: 'config is not valid JSON' };
  }
  const parsed = widgetConfigSchema.safeParse(json);
  if (parsed.success) return { config: parsed.data };
  const issues = parsed.error.issues
    .slice(0, 3)
    .map((issue) => (issue.path.join('.') || 'config') + ': ' + issue.code);
  return { problem: issues.join('; ').slice(0, 200) };
}

/** The widget's embedded configuration, or null when it is missing, repeated or malformed. */
export function extractWidgetConfig(html: string): WidgetConfig | null {
  const read = readWidgetConfig(html);
  return 'config' in read ? read.config : null;
}
