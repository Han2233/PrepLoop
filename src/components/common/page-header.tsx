import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Page title area: one h1 per page, with optional context above and actions beside it. */
export function PageHeader({
  title,
  eyebrow,
  description,
  meta,
  actions,
  className,
  as: Heading = 'h1',
}: {
  title: ReactNode;
  eyebrow?: ReactNode;
  description?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  className?: string;
  /** Previews embed the header in another page; real pages keep the default h1. */
  as?: 'h1' | 'h2';
}) {
  return (
    <header
      data-slot="page-header"
      className={cn('flex flex-wrap items-end justify-between gap-x-4 gap-y-3', className)}
    >
      <div className="grid min-w-0 gap-1">
        {eyebrow && <p className="text-meta text-muted-foreground wrap-anywhere">{eyebrow}</p>}
        <Heading className="text-heading font-bold tracking-tight wrap-anywhere">{title}</Heading>
        {description && (
          <p className="text-body text-muted-foreground max-w-prose wrap-anywhere">{description}</p>
        )}
        {meta && (
          <div className="text-caption text-muted-foreground mt-1 flex flex-wrap items-start gap-x-4 gap-y-2">
            {meta}
          </div>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
