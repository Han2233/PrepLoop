import { z } from 'zod';

export const jobStatuses = [
  'queued',
  'running',
  'awaiting_user',
  'succeeded',
  'failed',
  'cancelled',
] as const;
export const jobStatusSchema = z.enum(jobStatuses);
export type JobStatus = z.infer<typeof jobStatusSchema>;

/** Where one of the viewer's queued jobs stands in its worker lane (O1-19). */
export type QueueWait = {
  lane: 'interactive' | 'background';
  slots: number;
  running: number;
  ahead: number;
  retryInSeconds: number;
  /** How long the job has been due. */
  waitedSeconds: number;
};

/** One sentence telling the learner what a queued job is waiting for. */
export function queueWaitText({
  lane,
  slots,
  running,
  ahead,
  retryInSeconds,
  waitedSeconds,
}: QueueWait) {
  if (retryInSeconds > 0) return '上一次没有成功，约 ' + retryInSeconds + ' 秒后自动重试。';
  if (ahead === 0 && running < slots)
    return waitedSeconds > 25
      ? '等待时间稍长，后台处理服务可能暂时没有运行。可以先离开，稍后回来查看。'
      : '正在为你准备，通常几秒内开始。';
  const taskLabel = lane === 'interactive' ? '面试准备任务' : '后台任务';
  if (ahead > 0) {
    return (
      '前面还有 ' +
      ahead +
      ' 个' +
      taskLabel +
      '排队（当前 ' +
      running +
      ' 个进行中），轮到后自动开始。'
    );
  }
  return '当前有 ' + running + ' 个' + taskLabel + '正在处理，轮到后自动开始。';
}
