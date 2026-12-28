'use client';

import { SlidersHorizontal, X } from 'lucide-react';
import { useId, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';

/**
 * Consolidates route management disclosures (section duties, recent additions,
 * route diffs, coverage audits, uncertain items, and route rationale) into one
 * modal dialog so the left preparation rail stays calm and scannable.
 */
export function RouteDetailsDialog({
  label = '路线详情与管理',
  title = '路线详情与管理',
  description = '查看板块职责、更新变动、查漏状态与路线依据。',
  badge,
  children,
}: {
  label?: string;
  title?: string;
  description?: string;
  badge?: string;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const open = () => dialog.current?.showModal();
  const close = () => dialog.current?.close();

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-haspopup="dialog"
        onClick={open}
        className="text-muted-foreground hover:text-foreground w-full justify-between px-2.5"
      >
        <span className="inline-flex items-center gap-1.5">
          <SlidersHorizontal aria-hidden className="size-3.5 shrink-0" />
          {label}
        </span>
        {badge && (
          <span className="bg-primary-soft text-primary-soft-foreground text-caption rounded-full px-2 py-0.5 font-semibold tabular-nums">
            {badge}
          </span>
        )}
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClick={(event) => {
          if (event.target === event.currentTarget) close();
        }}
        className={cn(
          'bg-card text-foreground border-card-border rounded-card shadow-popover m-auto max-h-[calc(100dvh-2rem)] w-[min(42rem,calc(100%-2rem))] overflow-y-auto border p-0',
          'backdrop:bg-foreground/40',
        )}
      >
        <div className="grid gap-4 p-5 sm:p-6">
          <header className="border-border-subtle flex items-start justify-between gap-3 border-b pb-3">
            <div className="grid gap-1">
              <h2 id={titleId} className="text-title font-semibold">
                {title}
              </h2>
              {description && <p className="text-meta text-muted-foreground">{description}</p>}
            </div>
            <button
              type="button"
              aria-label="关闭"
              onClick={close}
              className="hover:bg-muted text-muted-foreground grid size-8 shrink-0 place-items-center rounded-full"
            >
              <X aria-hidden className="size-4" />
            </button>
          </header>
          <div className="grid gap-4">{children}</div>
        </div>
      </dialog>
    </>
  );
}
