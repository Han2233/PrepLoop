import { renderToStaticMarkup as render } from 'react-dom/server';
import { expect, it } from 'vitest';
import { jobStatuses } from '@/lib/job-status';
import { JobProgress, jobStatusLabel } from './job-progress';

it('labels every queue state, shows the step, and exposes a reason and action on failure', () => {
  for (const status of jobStatuses) {
    const props =
      status === 'failed'
        ? { status, reason: '暂时无法读取示例记录。', action: <button>重试任务</button> }
        : { status };
    const markup = render(<JobProgress {...props} step="整理示例记录" />);
    expect(markup).toContain(jobStatusLabel(status));
    expect(markup).toContain('整理示例记录');
    if (status === 'failed') {
      expect(markup).toContain('暂时无法读取示例记录。');
      expect(markup).toContain('重试任务');
    }
    if (status === 'running' || status === 'queued')
      expect(markup).toContain('关闭页面后，任务会继续处理。');
  }
});
