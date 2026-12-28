'use client';

import { useEffect, useId, useReducer, useRef, useState, type ReactNode, type Ref } from 'react';
import {
  initialWidgetFrame,
  widgetCommands,
  widgetDocument,
  widgetFrameReducer,
  widgetMessageSchema,
  widgetReadyTimeoutMs,
  widgetSandbox,
  widgetThemeVariables,
  type LessonWidget,
  type WidgetCue,
} from '@/lib/lesson-widget';

/** Copies the theme variables in effect at `element` so the widget matches the page. */
function themeAt(element: HTMLElement) {
  const style = getComputedStyle(element);
  const theme: Partial<Record<(typeof widgetThemeVariables)[number], string>> = {};
  for (const name of widgetThemeVariables) {
    const value = style.getPropertyValue('--' + name).trim();
    if (value) theme[name] = value;
  }
  return { theme, font: style.fontFamily };
}

/** Subscribes to OS light/dark color-scheme changes so legacy iframe widgets live-sync themes. */
export function subscribeColorSchemeChange(onChange: () => void) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

/**
 * Runs a model-generated widget in a sandboxed frame (ADR-0026): scripts only, no same-origin
 * access, and a policy without network. Messages are accepted only from this frame and checked.
 * Until the widget reports ready, and if it fails or stays silent, the static content shows.
 */
export function LessonWidgetFrame({
  widget,
  cues,
  sentence,
  fallback,
  onSummary,
}: {
  widget: LessonWidget;
  cues: readonly (WidgetCue | null)[];
  /** The narration sentence playing now; null when narration is not running. */
  sentence: number | null;
  fallback: ReactNode;
  onSummary?: (summary: string | null) => void;
}) {
  const host = useRef<HTMLDivElement | null>(null);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const [state, dispatch] = useReducer(widgetFrameReducer, initialWidgetFrame);
  const [srcDoc, setSrcDoc] = useState<string | null>(null);
  const applied = useRef<number | null>(null);

  // The document is built in the browser, where the current theme values are known.
  // Also listen for OS color-scheme changes so sandboxed widgets live-sync theme tokens.
  useEffect(() => {
    if (!host.current) return;
    const { theme, font } = themeAt(host.current);
    setSrcDoc(widgetDocument(widget.html, theme, font));
    return subscribeColorSchemeChange(() => {
      if (!host.current) return;
      const next = themeAt(host.current);
      const target = frame.current?.contentWindow;
      if (target) {
        target.postMessage(
          { channel: 'preploop-stage', type: 'theme', theme: next.theme, font: next.font },
          '*',
        );
      } else {
        setSrcDoc(widgetDocument(widget.html, next.theme, next.font));
      }
    });
  }, [widget.html]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow) return;
      const message = widgetMessageSchema.safeParse(event.data);
      if (message.success) dispatch(message.data);
    };
    window.addEventListener('message', onMessage);
    const timer = window.setTimeout(() => dispatch({ type: 'timeout' }), widgetReadyTimeoutMs);
    return () => {
      window.removeEventListener('message', onMessage);
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    onSummary?.(state.status === 'ready' ? state.summary : null);
  }, [onSummary, state.status, state.summary]);

  // Narration drives the widget sentence by sentence; a fresh frame starts from scratch.
  useEffect(() => {
    if (state.status !== 'ready') {
      applied.current = null;
      return;
    }
    const target = frame.current?.contentWindow;
    if (!target) return;
    for (const command of widgetCommands(cues, applied.current, sentence))
      target.postMessage({ channel: 'preploop-stage', ...command }, '*');
    applied.current = sentence;
  }, [cues, sentence, state.status]);

  const ready = state.status === 'ready';
  const describedBy = useId();
  return (
    <div ref={host} className="relative grid gap-2">
      {state.status !== 'fallback' && srcDoc && (
        <SandboxedFrame
          ref={frame}
          title={widget.config.title}
          describedBy={describedBy}
          srcDoc={srcDoc}
          height={ready ? state.height : null}
        />
      )}
      {!ready && fallback}
      <p id={describedBy} className="text-caption text-muted-foreground leading-relaxed">
        {state.status === 'fallback'
          ? '互动演示没有加载出来，先看上面的图和讲解。'
          : ready
            ? widget.description
            : '互动演示加载中…'}
      </p>
    </div>
  );
}

/**
 * The frame itself. `height` is null while loading: the frame keeps its full width so the widget
 * can measure itself, but stays invisible and out of the tab order.
 */
export function SandboxedFrame({
  ref,
  title,
  describedBy,
  srcDoc,
  height,
}: {
  ref?: Ref<HTMLIFrameElement>;
  title: string;
  describedBy: string;
  srcDoc: string;
  height: number | null;
}) {
  const ready = height !== null;
  return (
    <iframe
      ref={ref}
      title={title}
      aria-describedby={describedBy}
      aria-hidden={ready ? undefined : true}
      sandbox={widgetSandbox}
      srcDoc={srcDoc}
      referrerPolicy="no-referrer"
      tabIndex={ready ? undefined : -1}
      className={
        ready
          ? 'bg-card block w-full rounded-lg border-0'
          : 'pointer-events-none absolute inset-x-0 top-0 h-80 w-full border-0 opacity-0'
      }
      style={ready ? { height: Math.min(Math.max(height, 160), 720) } : undefined}
    />
  );
}
