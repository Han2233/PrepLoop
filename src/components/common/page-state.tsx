import { CircleAlert, Inbox, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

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
}: StateProps) {
  return (
    <div className="grid justify-items-start gap-3">
      <span className="bg-muted text-muted-foreground inline-flex size-10 items-center justify-center rounded-full">
        <Icon aria-hidden className="size-5" />
      </span>
      <div className="grid gap-1">
        <Heading
          className={Heading === 'h1' ? 'text-heading font-semibold' : 'text-title font-semibold'}
        >
          {title}
        </Heading>
        <p className="text-body text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  );
}

export function EmptyState(props: StateProps) {
  return <StateContent {...props} />;
}
export function ErrorState(props: StateProps) {
  return (
    <div role="alert">
      <StateContent icon={CircleAlert} {...props} />
    </div>
  );
}

export function LoadingState({ label = '正在加载…' }: { label?: string }) {
  return (
    <div role="status" className="grid gap-3">
      <span className="text-meta text-muted-foreground">{label}</span>
      <div aria-hidden className="grid gap-2 motion-safe:animate-pulse">
        <span className="bg-muted h-3 w-1/3 rounded-full" />
        <span className="bg-muted h-3 w-5/6 rounded-full" />
        <span className="bg-muted h-3 w-2/3 rounded-full" />
      </div>
    </div>
  );
}

export function WorkspaceLoading() {
  return <LoadingState label="正在加载工作区…" />;
}
