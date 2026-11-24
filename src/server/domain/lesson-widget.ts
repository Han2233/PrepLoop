import { Script } from 'node:vm';
import {
  readWidgetConfig,
  widgetHtmlLimit,
  type LessonWidget,
  type WidgetConfig,
} from '../../lib/lesson-widget';

/** Why a generated widget was not stored; the step then keeps its static diagram or text. */
export type WidgetRejection =
  'too_long' | 'structure' | 'config' | 'external' | 'navigation' | 'form' | 'script' | 'contract';

// Namespace identifiers that inline SVG needs; they are names, never fetched.
const namespaces =
  /https?:\/\/www\.w3\.org\/(?:2000\/svg|1999\/xlink|1999\/xhtml|XML\/1998\/namespace)/gi;

// Checked against the markup with script and style bodies removed, so code such as `i < frame`
// or `img.src = data` is not mistaken for a tag or an attribute.
const markupRules: [RegExp, WidgetRejection][] = [
  [/<\s*form\b/i, 'form'],
  [/<\s*meta\b[^>]*http-equiv\s*=\s*["']?refresh/i, 'navigation'],
  [/<\s*(?:link|iframe|frame|object|embed|portal|base)\b/i, 'external'],
  // Resource attributes may only point inside the page or at inline data.
  [
    /<[a-z][^>]*\s(?:src|href|action|formaction|poster|srcset|background|xlink:href)\s*=\s*(?!["']?\s*(?:#|data:))/i,
    'external',
  ],
];
const documentRules: [RegExp, WidgetRejection][] = [
  [/\.\s*(?:submit|requestSubmit)\s*\(/, 'form'],
  [/\b(?:window|document|self|globalThis)\s*\.\s*location\b/, 'navigation'],
  [/(?<![.\w$])location\s*\.\s*(?:href|assign|replace|reload)\b/, 'navigation'],
  [/(?<![.\w$])(?<!(?:let|const|var)\s+)location\s*=(?!=)/, 'navigation'],
  [/\bwindow\s*\.\s*open\s*\(/, 'navigation'],
  [/\b(?:top|parent|opener)\s*\.\s*(?:location|document)\b/, 'navigation'],
  [/\bhistory\s*\.\s*(?:pushState|replaceState|back|forward|go)\s*\(/, 'navigation'],
  [/\btarget\s*=\s*["']?_(?:top|parent|blank)/i, 'navigation'],
  [/\bhttps?:\/\//i, 'external'],
  [/\burl\(\s*(?!["']?\s*(?:#|data:))/, 'external'],
  [/@import\b/i, 'external'],
  [/\bjavascript:/i, 'external'],
  [/\bfetch\s*\(/, 'external'],
  [
    /\bnew\s+(?:XMLHttpRequest|WebSocket|EventSource|(?:Shared)?Worker|RTCPeerConnection)\b/,
    'external',
  ],
  [/\b(?:sendBeacon|importScripts)\s*\(/, 'external'],
  [/\bimport\s*\(/, 'external'],
  [
    /\bcreateElement\s*\(\s*["'`](?:iframe|frame|object|embed|link|base|form|script|meta)["'`]/i,
    'external',
  ],
];
// The frame's policy forbids eval; persistent browser stores are unavailable in the sandbox.
const unsafeScript = [
  /\beval\s*\(/,
  /\bnew\s+Function\s*\(/,
  /\bset(?:Timeout|Interval)\s*\(\s*["'`]/,
  /\bdocument\s*\.\s*cookie\b/,
  /\bindexedDB\b/,
];

function scripts(html: string) {
  return [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)].map(
    ([, attributes = '', source = '']) => ({
      type: /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attributes)?.[1]?.toLowerCase() ?? '',
      config: /\bid\s*=\s*["']?widget-config\b/i.test(attributes),
      source,
    }),
  );
}

/**
 * Checks a generated widget before it is stored (ADR-0026): size, document structure, the embedded
 * configuration and its targets, the PrepLoop bridge, script syntax, and anything that would reach
 * the network, leave the page or submit a form. The sandbox and content security policy still
 * apply at runtime; this gate keeps such widgets out of lessons altogether.
 */
export function checkWidgetHtml(
  html: string,
): { config: WidgetConfig } | { rejected: WidgetRejection; detail?: string } {
  if (html.length > widgetHtmlLimit) return { rejected: 'too_long' };
  if (!/<html[\s>]/i.test(html) || !/<body[\s>]/i.test(html)) return { rejected: 'structure' };
  const scanned = html.replace(namespaces, '');
  const markup = scanned.replace(/<(script|style)\b([^>]*)>[\s\S]*?<\/\1\s*>/gi, '<$1$2>');
  for (const [rule, reason] of markupRules) if (rule.test(markup)) return { rejected: reason };
  for (const [rule, reason] of documentRules) if (rule.test(scanned)) return { rejected: reason };
  const read = readWidgetConfig(html);
  if ('problem' in read) return { rejected: 'config', detail: read.problem };
  const { config } = read;
  const ids = new Set([...html.matchAll(/\bid\s*=\s*["']([^"']+)["']/gi)].map(([, id]) => id));
  const missing = config.targets.filter((target) => !ids.has(target.id)).map((t) => t.id);
  if (missing.length)
    return {
      rejected: 'config',
      detail: ('targets not in page: ' + missing.join(', ')).slice(0, 200),
    };
  if (!/\bPrepLoop\s*\.\s*register\s*\(/.test(html)) return { rejected: 'contract' };
  if (unsafeScript.some((rule) => rule.test(scanned))) return { rejected: 'script' };
  for (const script of scripts(html)) {
    if (script.config) continue;
    if (
      script.type &&
      script.type !== 'text/javascript' &&
      script.type !== 'application/javascript'
    )
      return { rejected: 'script' };
    try {
      // Compiles without running, to catch a truncated or malformed script.
      new Script(script.source);
    } catch {
      return { rejected: 'script' };
    }
  }
  return { config };
}

/** The widget as the lesson reviewer reads it: its declared purpose and initial state, not code. */
export function widgetReviewText({ config, description }: LessonWidget) {
  return (
    '互动演示「' +
    config.title +
    '」：' +
    description +
    ' 初始状态：' +
    config.summary +
    ' 可指向：' +
    config.targets.map((target) => target.label).join('、') +
    '。'
  );
}
