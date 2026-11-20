import type { ComponentProps } from 'react';

export function Button({ className = '', ...props }: ComponentProps<'button'>) {
  return (
    <button
      data-slot="button"
      className={`bg-primary text-meta text-primary-foreground inline-flex h-9 items-center justify-center rounded-full px-5 font-medium disabled:opacity-50 ${className}`}
      {...props}
    />
  );
}
