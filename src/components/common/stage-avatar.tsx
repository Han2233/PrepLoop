import { cn } from '@/lib/utils';

/** A control on the dark stage: translucent surface, stage text, full radius. */
export const stageButton =
  'inline-flex h-9 items-center gap-1.5 rounded-full border border-stage-border bg-stage-surface px-3 text-meta font-medium text-stage-foreground transition-colors hover:bg-stage-surface-hover disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4';

/**
 * The speaker on a stage (classroom teacher, interviewer): a text initial, never an illustration,
 * with a ring while speaking (frontend.md, stage).
 */
export function StageAvatar({ label, speaking }: { label: string; speaking: boolean }) {
  return (
    <span className="relative grid size-11 shrink-0 place-items-center" aria-hidden>
      {speaking && (
        <span className="border-live motion-safe:animate-speaking absolute -inset-1.5 rounded-full border-2" />
      )}
      <span className="bg-avatar text-avatar-foreground text-title grid size-11 place-items-center rounded-full font-extrabold">
        {label}
      </span>
    </span>
  );
}

/** Animated bars while speech plays; dimmed while it loads, hidden otherwise. */
export function AudioBars({ phase }: { phase: 'none' | 'loading' | 'speaking' | 'silent' }) {
  if (phase !== 'speaking' && phase !== 'loading') return null;
  return (
    <span aria-hidden className="inline-flex h-3.5 items-end gap-0.5">
      {[0, 1, 2, 3].map((i) => (
        <span
          key={i}
          className={cn(
            'bg-live h-full w-0.5 origin-bottom rounded-full',
            phase === 'speaking' ? 'motion-safe:animate-audio-bar' : 'opacity-60',
          )}
          style={{ animationDelay: `${i * 0.18}s` }}
        />
      ))}
    </span>
  );
}
