import { ChevronDown, MessageSquareText } from 'lucide-react';
import type { ReviewNote } from '@/lib/lesson';

/** Audit comments that remained when a course covering every route requirement was published. */
export function ReviewNotes({ notes }: { notes: readonly ReviewNote[] }) {
  if (!notes.length) return null;
  return (
    <details className="group text-meta text-muted-foreground min-w-0">
      <summary className="flex min-h-6 w-fit cursor-pointer list-none items-center gap-1.5 font-medium">
        <MessageSquareText aria-hidden className="size-4" />
        {'审课备注（' + notes.length + '）'}
        <ChevronDown aria-hidden className="size-4 group-open:rotate-180" />
      </summary>
      <p className="mt-2 leading-relaxed">
        路线要求都已讲到。审课对下面的说法仍有修改意见，阅读时可以留意。
      </p>
      <ul className="mt-2 grid gap-3">
        {notes.map((note, i) => (
          <li key={i} className="grid gap-1">
            <blockquote className="border-border border-s-2 ps-3 leading-relaxed">
              {note.quote}
            </blockquote>
            <p className="text-foreground leading-relaxed">{note.instruction}</p>
          </li>
        ))}
      </ul>
    </details>
  );
}
