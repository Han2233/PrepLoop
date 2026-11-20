'use client';

import { ChevronDown, TextQuote } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';

export function EvidenceDisclosure({
  count,
  skillTitle,
  children,
}: {
  count: number;
  skillTitle: string;
  children: ReactNode;
}) {
  const panelId = useId();
  const [open, setOpen] = useState(false);
  return (
    <div className="grid min-w-0 justify-items-start gap-2">
      <Button
        type="button"
        size="sm"
        variant="secondary"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
        className="text-muted-foreground group aria-expanded:bg-muted aria-expanded:text-foreground gap-1.5 px-2.5 [@media(scripting:none)]:hidden"
      >
        <TextQuote aria-hidden />
        <span>
          {open ? '收起' : '查看'} {count} 条依据<span className="sr-only">，{skillTitle}</span>
        </span>
        <ChevronDown
          aria-hidden
          className="group-aria-expanded:rotate-180 motion-safe:transition-transform"
        />
      </Button>
      <div
        id={panelId}
        className={cn(
          'rounded-item bg-muted/60 w-full max-w-prose px-4',
          !open && 'hidden [@media(scripting:none)]:block',
        )}
      >
        {children}
      </div>
    </div>
  );
}
