import { expect, it } from 'vitest';
import { queueWaitText } from './job-status';

const wait = {
  lane: 'background' as const,
  slots: 2,
  running: 0,
  ahead: 0,
  retryInSeconds: 0,
  waitedSeconds: 0,
};

it('explains queue state in calm user-facing copy without worker slot jargon', () => {
  const ready = queueWaitText(wait);
  const stalled = queueWaitText({ ...wait, waitedSeconds: 30 });
  const busyBackground = queueWaitText({ ...wait, running: 2 });
  const queuedBackground = queueWaitText({ ...wait, running: 2, ahead: 3 });
  const queuedInteractive = queueWaitText({ ...wait, lane: 'interactive', running: 1, ahead: 1 });
  const retrying = queueWaitText({ ...wait, ahead: 4, retryInSeconds: 8 });

  expect(ready).toBe('正在为你准备，通常几秒内开始。');
  expect(queueWaitText({ ...wait, waitedSeconds: 20 })).toBe('正在为你准备，通常几秒内开始。');
  expect(stalled).toBe('等待时间稍长，后台处理服务可能暂时没有运行。可以先离开，稍后回来查看。');
  expect(busyBackground).toBe('当前有 2 个后台任务正在处理，轮到后自动开始。');
  expect(queuedBackground).toBe('前面还有 3 个后台任务排队（当前 2 个进行中），轮到后自动开始。');
  expect(queuedInteractive).toBe(
    '前面还有 1 个面试准备任务排队（当前 1 个进行中），轮到后自动开始。',
  );
  expect(retrying).toBe('上一次没有成功，约 8 秒后自动重试。');

  for (const text of [
    ready,
    stalled,
    busyBackground,
    queuedBackground,
    queuedInteractive,
    retrying,
  ]) {
    expect(text).not.toContain('处理位');
  }
});
