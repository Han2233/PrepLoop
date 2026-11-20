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
    <div className="grid gap-2">
      {evidence.map(({ source, quote, charStart, charEnd }) => {
        const resume = source === 'resume';
        const query = new URLSearchParams({
          version: resume ? versions.resumeId : versions.jdId,
          start: String(charStart),
          end: String(charEnd),
        });
        return (
          <blockquote key={source} className="border-border border-l-2 pl-3">
            <p className="text-body text-foreground wrap-anywhere whitespace-pre-wrap">{quote}</p>
            <Link
              className="text-meta text-primary inline-flex min-h-6 items-center underline-offset-4 hover:underline"
              href={
                '/projects/' + projectId + '/documents/' + source + '?' + query + '#source-excerpt'
              }
            >
              {documentLabels[source]} V{resume ? versions.resumeVersion : versions.jdVersion} ·
              查看原文
            </Link>
          </blockquote>
        );
      })}
    </div>
  );
}
