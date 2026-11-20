import type { ComponentProps } from 'react';

export function Input({ className = '', ...props }: ComponentProps<'input'>) {
  return (
    <input
      data-slot="input"
      className={`border-input bg-background text-body text-foreground focus-visible:ring-ring aria-invalid:border-destructive h-10 w-full rounded-lg border px-3 focus-visible:ring-2 ${className}`}
      {...props}
    />
  );
}
