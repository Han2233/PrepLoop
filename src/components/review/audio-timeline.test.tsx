import { createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AudioTimeline, pointerRatioToMs } from './audio-timeline';

describe('AudioTimeline custom controls and scrubbing', () => {
  it('computes clamped millisecond seek targets from pointer position over a track', () => {
    const rect = { left: 100, width: 400 };
    expect(pointerRatioToMs(100, rect, 60000)).toBe(0);
    expect(pointerRatioToMs(300, rect, 60000)).toBe(30000);
    expect(pointerRatioToMs(500, rect, 60000)).toBe(60000);
    expect(pointerRatioToMs(40, rect, 60000)).toBe(0);
    expect(pointerRatioToMs(900, rect, 60000)).toBe(60000);
    expect(pointerRatioToMs(250, { left: 100, width: 0 }, 60000)).toBe(0);
  });

  it('renders custom play/pause, -10s/+10s, playback speed pills, and keeps native audio hidden', () => {
    const html = renderToStaticMarkup(
      <AudioTimeline
        recordingId="rec-1"
        audioRef={createRef<HTMLAudioElement>()}
        questions={[]}
        speech={[]}
        byId={new Map()}
        position={15000}
        current={[]}
        selection="q-1"
        onSelect={() => {}}
        onClock={() => {}}
        onReady={() => {}}
      />,
    );

    expect(html).toContain('aria-label="播放"');
    expect(html).toContain('aria-label="后退 10 秒"');
    expect(html).toContain('aria-label="前进 10 秒"');
    expect(html).toContain('-10s');
    expect(html).toContain('+10s');
    for (const rate of ['1.0x', '1.25x', '1.5x', '2.0x']) {
      expect(html).toContain(rate);
    }
    expect(html).toContain('Space 播放');
    expect(html).toContain('class="sr-only"');
    expect(html).not.toMatch(/<audio[^>]*controls/);
  });
});
