'use client';
import { useEffect, useState } from 'react';
import { CircleCheck, FolderOpen } from 'lucide-react';
import { jobStatuses, jobStatusSchema, type JobStatus } from '@/lib/job-status';
import { JobProgress, jobStatusLabel } from '../common/job-progress';
import { EmptyState, ErrorState, LoadingState } from '../common/page-state';
import { Button } from '../ui/button';

const previews = [
  { key: 'empty', text: '空状态' },
  { key: 'loading', text: '加载中' },
  { key: 'error', text: '错误' },
] as const;
type State = (typeof previews)[number]['key'] | 'loaded' | 'retrying';

export function StatePreview() {
  const [state, setState] = useState<State>('empty');
  const [job, setJob] = useState<JobStatus>('running');
  useEffect(() => {
    if (state !== 'retrying') return;
    const timer = setTimeout(() => setState('loaded'), 650);
    return () => clearTimeout(timer);
  }, [state]);
  return (
    <div className="grid gap-4 p-4 sm:p-5">
      <div role="group" aria-label="选择页面状态" className="flex flex-wrap gap-1">
        {previews.map(({ key, text }) => (
          <Button
            size="sm"
            key={key}
            variant={state === key ? 'soft' : 'ghost'}
            aria-pressed={state === key}
            onClick={() => setState(key)}
          >
            {text}
          </Button>
        ))}
      </div>
      <div className="rounded-item border-border bg-card min-h-32 border p-4">
        {state === 'empty' && (
          <EmptyState
            icon={FolderOpen}
            title="还没有练习记录"
            description="加载一条示例记录，查看有内容时的状态。"
            action={
              <Button size="sm" variant="secondary" onClick={() => setState('retrying')}>
                加载示例
              </Button>
            }
          />
        )}
        {(state === 'loading' || state === 'retrying') && (
          <LoadingState label="正在加载练习记录…" />
        )}
        {state === 'error' && (
          <ErrorState
            title="暂时无法加载记录"
            description="可以重新加载这条示例记录。"
            action={
              <Button size="sm" variant="secondary" onClick={() => setState('retrying')}>
                重新加载
              </Button>
            }
          />
        )}
        {state === 'loaded' && (
          <p role="status" className="text-body inline-flex items-center gap-2">
            <CircleCheck aria-hidden className="text-success size-4" />
            示例记录已加载。
          </p>
        )}
      </div>
      <div className="border-border grid gap-3 border-t pt-4">
        <label className="text-meta flex flex-wrap items-center justify-between gap-2 font-semibold">
          后台任务
          <select
            className="border-border bg-card text-caption min-h-[30px] rounded-lg border px-2 font-normal"
            value={job}
            onChange={(event) => setJob(jobStatusSchema.parse(event.target.value))}
          >
            {jobStatuses.map((status) => (
              <option key={status} value={status}>
                {jobStatusLabel(status)}
              </option>
            ))}
          </select>
        </label>
        {job === 'failed' ? (
          <JobProgress
            status="failed"
            step="读取示例记录"
            reason="暂时无法读取示例记录。"
            action={
              <Button size="sm" variant="secondary" onClick={() => setJob('queued')}>
                重试任务
              </Button>
            }
          />
        ) : (
          <JobProgress status={job} step="整理示例记录" />
        )}
      </div>
    </div>
  );
}
