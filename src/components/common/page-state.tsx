import { CircleAlert, Inbox, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

type StateProps = {
  title: string;
  description: string;
  action: ReactNode;
  icon?: LucideIcon;
  heading?: 'h1' | 'h2';
};

function StateContent({
  icon: Icon = Inbox,
  title,
  description,
  action,
  heading: Heading = 'h2',
  tone,
}: StateProps & { tone: 'neutral' | 'error' }) {
  return (
    <div className="grid justify-items-start gap-4">
      <span
        className={cn(
          'rounded-item inline-flex size-11 items-center justify-center',
          tone === 'error'
            ? 'bg-muted text-error-foreground'
            : 'bg-primary-soft text-primary-soft-foreground',
        )}
      >
        <Icon aria-hidden className="size-5" />
      </span>
      <div className="grid gap-1">
        <Heading
          className={
            Heading === 'h1' ? 'text-heading font-bold tracking-tight' : 'text-title font-semibold'
          }
        >
          {title}
        </Heading>
        <p className="text-body text-muted-foreground max-w-prose">{description}</p>
      </div>
      {action}
    </div>
  );
}

export function EmptyState(props: StateProps) {
  return <StateContent tone="neutral" {...props} />;
}
export function ErrorState(props: StateProps) {
  return (
    <div role="alert">
      <StateContent tone="error" icon={CircleAlert} {...props} />
    </div>
  );
}

/** Route-level loading: a skeleton of the page title and its first card. */
export function LoadingState({ label = '正在加载…' }: { label?: string }) {
  return (
    <div role="status" className="grid gap-4">
      <span className="text-meta text-muted-foreground">{label}</span>
      <div aria-hidden className="grid gap-4 motion-safe:animate-pulse">
        <span className="bg-track h-7 w-56 max-w-full rounded-full" />
        <div className="rounded-card border-card-border bg-card shadow-card grid gap-3 border p-5">
          <span className="bg-track h-3 w-1/3 rounded-full" />
          <span className="bg-track h-3 w-5/6 rounded-full" />
          <span className="bg-track h-3 w-2/3 rounded-full" />
        </div>
      </div>
    </div>
  );
}

export function WorkspaceLoading() {
  return <LoadingState label="正在加载工作区…" />;
}
