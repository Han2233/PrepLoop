import { ChevronRight, History, Mic, Repeat2, Upload } from 'lucide-react';
import Link from 'next/link';
import { ProjectDate } from '@/components/projects/document-meta';
import { Card } from '@/components/ui/card';
import { sessionPath, sessionProgress, type SessionRecord } from '@/lib/session-progress';
import type { ReviewCounts } from './next-step';

type Session = SessionRecord & { startedAt: Date };

const kinds = {
  mock: { label: '模拟面试', icon: Mic },
  retake: { label: '原题复测', icon: Repeat2 },
  upload: { label: '录音转写', icon: Upload },
} as const;

/** The project's latest interviews and reviews in the sidebar (O1-22). */
export function RecentSessions({
  sessions,
  counts,
}: {
  sessions: Session[];
  counts: Map<string, ReviewCounts | null>;
}) {
  if (!sessions.length) return null;
  return (
    <Card aria-labelledby="recent-title" className="grid gap-2 p-4">
      <h2 id="recent-title" className="text-title flex items-center gap-2 px-1 font-semibold">
        <History aria-hidden className="text-primary-soft-foreground size-5" />
        最近面试与复盘
      </h2>
      <ul className="grid gap-1">
        {sessions.map((session) => {
          const kind = kinds[session.source as keyof typeof kinds] ?? kinds.mock;
          const Icon = kind.icon;
          const { state, label } = sessionProgress(session);
          const tally =
            state === 'reviewed' && session.reviewId ? counts.get(session.reviewId) : null;
          const href = sessionPath(session);
          return (
            <li key={session.id}>
              <Link
                href={href}
                className="rounded-item hover:bg-muted flex items-center gap-3 p-2.5"
              >
                <span className="bg-primary-soft text-primary-soft-foreground grid size-9 shrink-0 place-items-center rounded-xl">
                  <Icon aria-hidden className="size-4" />
                </span>
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="text-meta flex flex-wrap items-center gap-2 font-semibold">
                    {kind.label}
                    <span className="text-caption text-subtle-foreground font-normal">
                      <ProjectDate date={session.startedAt} />
                    </span>
                  </span>
                  <span className="text-caption text-muted-foreground flex flex-wrap gap-x-2.5">
                    <span>{label}</span>
                    {tally && (
                      <>
                        <span className="text-status-demonstrated font-semibold">
                          已展现 {tally.demonstrated}
                        </span>
                        <span className="text-status-gap font-semibold">
                          待练习 {tally.practice}
                        </span>
                        <span className="text-status-unverified font-semibold">
                          待澄清 {tally.clarify}
                        </span>
                      </>
                    )}
                  </span>
                </span>
                <ChevronRight aria-hidden className="text-subtle-foreground size-4 shrink-0" />
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
