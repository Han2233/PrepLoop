import { ChevronRight, History, Mic, Repeat2, Upload } from 'lucide-react';
import Link from 'next/link';
import { ProjectDate } from '@/components/projects/document-meta';
import { Card } from '@/components/ui/card';
import { interviewPath } from '@/lib/interviews';
import { recordingPath } from '@/lib/recordings';
import { reviewPath } from '@/lib/review-detail';
import type { ReviewCounts } from './next-step';

type Session = {
  id: string;
  source: string;
  status: string;
  startedAt: Date;
  reviewId: string | null;
};

const kinds = {
  mock: { label: '模拟面试', icon: Mic },
  retake: { label: '原题复测', icon: Repeat2 },
  upload: { label: '录音转写', icon: Upload },
} as const;

function stateLabel(session: Session) {
  if (session.reviewId) return '已复盘';
  if (session.source === 'upload') return '转写记录';
  if (session.status === 'completed') return '已结束';
  if (session.status === 'abandoned') return '已放弃';
  return '进行中';
}

/** The project's latest interviews and reviews in the sidebar (O1-22). */
export function RecentSessions({
  projectId,
  sessions,
  counts,
}: {
  projectId: string;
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
          const tally = session.reviewId ? counts.get(session.reviewId) : null;
          const href = session.reviewId
            ? reviewPath(projectId, session.reviewId)
            : session.source === 'upload'
              ? recordingPath(projectId, session.id)
              : interviewPath(projectId, session.id);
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
                    <span>{stateLabel(session)}</span>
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
