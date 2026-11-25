'use client';

import { Settings2, X } from 'lucide-react';
import { useId, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { stageButton } from './stage-avatar';

/**
 * Opens account settings over the current page (O1-19), so changing interview or narration
 * settings never leaves the project or the question being answered. The settings form inside
 * saves through its own action; closing returns to the same place.
 */
export function SettingsDialog({
  label,
  title,
  description,
  appearance = 'ghost',
  size = 'sm',
  children,
}: {
  label: string;
  title: string;
  description?: string;
  /** `stage` is the icon-only button on the interview stage. */
  appearance?: 'ghost' | 'secondary' | 'stage';
  size?: 'sm' | 'lg';
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const open = () => dialog.current?.showModal();
  const close = () => dialog.current?.close();
  return (
    <>
      {appearance === 'stage' ? (
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={label}
          title={label}
          onClick={open}
          className={stageButton + ' w-9 justify-center px-0'}
        >
          <Settings2 aria-hidden />
        </button>
      ) : (
        <Button
          type="button"
          variant={appearance}
          size={size}
          aria-haspopup="dialog"
          onClick={open}
        >
          <Settings2 aria-hidden />
          {label}
        </Button>
      )}
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClick={(event) => {
          // A click on the backdrop lands on the dialog element itself.
          if (event.target === event.currentTarget) close();
        }}
        className={cn(
          'bg-card text-foreground border-card-border rounded-card shadow-popover m-auto max-h-[calc(100dvh-2rem)] w-[min(40rem,calc(100%-2rem))] overflow-y-auto border p-0',
          'backdrop:bg-foreground/40',
        )}
      >
        <div className="grid gap-4 p-5 sm:p-6">
          <header className="flex items-start justify-between gap-3">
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
          {children}
        </div>
      </dialog>
    </>
  );
}
