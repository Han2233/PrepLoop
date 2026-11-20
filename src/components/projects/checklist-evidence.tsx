import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import type { PrepItem } from '@/lib/prep-checklist';
import { documentLabels } from '@/lib/project-documents';

type DocumentVersions = {
  resumeId: string;
  jdId: string;
  resumeVersion: number;
  jdVersion: number;
};

export function ChecklistEvidence({
  projectId,
  versions,
  evidence,
}: {
  projectId: string;
  versions: DocumentVersions;
  evidence: PrepItem['evidence'];
}) {
  return (
    <ul className="divide-border divide-y">
      {evidence.map(({ source, quote, charStart, charEnd }) => {
        const resume = source === 'resume';
        const sourceLabel =
          documentLabels[source] + ' V' + (resume ? versions.resumeVersion : versions.jdVersion);
        const query = new URLSearchParams({
          version: resume ? versions.resumeId : versions.jdId,
          start: String(charStart),
          end: String(charEnd),
        });
        return (
          <li key={source} className="grid min-w-0 gap-1 py-3">
            <div className="flex flex-wrap items-center justify-between gap-x-3">
              <span className="text-caption text-muted-foreground font-medium">{sourceLabel}</span>
              <Link
                className="text-caption text-primary-soft-foreground inline-flex min-h-6 items-center gap-1 underline-offset-4 hover:underline"
                aria-label={sourceLabel + ' · 查看原文'}
                href={
                  '/projects/' +
                  projectId +
                  '/documents/' +
                  source +
                  '?' +
                  query +
                  '#source-excerpt'
                }
              >
                查看原文 <ArrowRight aria-hidden className="size-3.5" />
              </Link>
            </div>
            <blockquote className="text-body text-foreground wrap-anywhere whitespace-pre-wrap">
              {quote}
            </blockquote>
          </li>
        );
      })}
    </ul>
  );
}
