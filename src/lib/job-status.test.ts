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

it('says what a queued job waits for', () => {
  expect(queueWaitText(wait)).toBe('处理位空闲，通常几秒内开始。');
  expect(queueWaitText({ ...wait, waitedSeconds: 45 })).toBe(
    '处理位空闲却还没开始，后台服务可能暂时没有运行。可以先离开，稍后回来查看。',
  );
  expect(queueWaitText({ ...wait, running: 2 })).toBe(
    '2 个正在处理（短课生成、复盘、转写等后台任务共用 2 个处理位），轮到后自动开始。',
  );
  expect(queueWaitText({ ...wait, running: 2, ahead: 3 })).toBe(
    '前面还有 3 个任务排队，2 个正在处理（短课生成、复盘、转写等后台任务共用 2 个处理位），轮到后自动开始。',
  );
  expect(queueWaitText({ ...wait, lane: 'interactive', running: 1, ahead: 1 })).toBe(
    '前面还有 1 个任务排队，1 个正在处理（面试出题共用 2 个处理位），轮到后自动开始。',
  );
  expect(queueWaitText({ ...wait, ahead: 4, retryInSeconds: 8 })).toBe(
    '上一次没有成功，约 8 秒后自动重试。',
  );
});
