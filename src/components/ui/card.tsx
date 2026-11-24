import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

const cardVariants = cva('rounded-card text-card-foreground border p-5', {
  variants: {
    variant: {
      /** Floating panel on the page ground. */
      default: 'bg-card border-card-border shadow-card',
      /** The page's one primary block, such as the next step or the session overview. */
      raised: 'bg-raised border-raised-border shadow-raised',
      /** Secondary block inside or beside a card: quotes, sources, inconclusive feedback. */
      inset: 'bg-muted border-transparent',
    },
  },
  defaultVariants: { variant: 'default' },
});

export function Card({
  className,
  variant,
  ...props
}: ComponentProps<'section'> & VariantProps<typeof cardVariants>) {
  return (
    <section
      data-slot="card"
      data-variant={variant ?? 'default'}
      className={cn(cardVariants({ variant }), className)}
      {...props}
    />
  );
}
