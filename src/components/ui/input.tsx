import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return (
    <input
      data-slot="input"
      className={cn(
        'border-input bg-background text-body text-foreground placeholder:text-subtle-foreground aria-invalid:border-error-foreground h-10 w-full min-w-0 rounded-lg border px-3 disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}
