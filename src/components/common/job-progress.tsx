import { CircleAlert, CircleCheck, CircleDashed, CirclePause, CircleX, Clock3 } from 'lucide-react';
import type { ReactNode } from 'react';
import type { JobStatus } from '@/lib/job-status';
import { personalKeyErrorMessage } from '@/lib/deepseek-key';
import { Badge } from '../ui/badge';

const states = {
  queued: { label: '排队中', icon: Clock3 },
  running: { label: '处理中', icon: CircleDashed },
  awaiting_user: { label: '等待你校对', icon: CirclePause },
  succeeded: { label: '完成', icon: CircleCheck },
  failed: { label: '失败', icon: CircleAlert },
  cancelled: { label: '已取消', icon: CircleX },
} satisfies Record<JobStatus, { label: string; icon: typeof Clock3 }>;
type Props = {
  step: string;
  errorCode?: string | null;
  /** For a queued job, what it is waiting for (O1-19). */
  waiting?: ReactNode;
} & (
  | { status: 'failed'; reason: string; action: ReactNode }
  | { status: Exclude<JobStatus, 'failed'>; action?: ReactNode; reason?: never }
);

export function jobStatusLabel(status: JobStatus) {
  return states[status].label;
}

export function JobProgress({ status, step, reason, errorCode, action, waiting }: Props) {
  const { icon: Icon, label } = states[status];
  return (
    <div className="grid justify-items-start gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Badge>
          <Icon aria-hidden />
          {label}
        </Badge>
        <span className="text-meta">{step}</span>
      </div>
      {reason && (
        <p className="text-meta text-error-foreground">
          {personalKeyErrorMessage(errorCode) ?? reason}
        </p>
      )}
      {status === 'queued' && waiting}
      {(status === 'queued' || status === 'running') && (
        <p className="text-caption text-muted-foreground">关闭页面后，任务会继续处理。</p>
      )}
      {action}
    </div>
  );
}
