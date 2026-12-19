import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { RefreshWhilePending } from '@/components/common/refresh-while-pending';
import { routeRefreshStatus } from '@/server/services/project-refresh';
import { PracticePath } from '@/components/projects/practice-path';
import { projectHeading } from '@/lib/project-heading';
import { projectIdSchema } from '@/lib/project-documents';
import { requireOwner } from '@/server/next/auth';
import { remediationLessonIds } from '@/server/services/lessons';
import { listInterviews } from '@/server/services/interviews';
import { projectOverview, projectRoles } from '@/server/services/projects';

export default async function ProjectLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ projectId: string }>;
}) {
  const ctx = await requireOwner();
  const id = projectIdSchema.safeParse((await params).projectId);
  if (!id.success) notFound();
  // The shared layout survives navigation. Follow updates here even if the learner
  // leaves the materials page before the worker publishes a new heading.
  const [refresh, roles, sessions, remediation] = await Promise.all([
    routeRefreshStatus(ctx, id.data),
    projectRoles(),
    listInterviews(ctx, id.data),
    remediationLessonIds(ctx, id.data),
  ]);
  const overview = await projectOverview(ctx, id.data);
  if (!overview) notFound();
  const updating = refresh?.status === 'queued' || refresh?.status === 'running';
  const { project } = overview;
  return (
    <>
      {updating && <RefreshWhilePending />}
      <PracticePath
        home={'/projects/' + id.data}
        title={
          refresh
            ? updating
              ? '正在更新准备路线'
              : '准备路线待更新'
            : project.intakeGoal === null
              ? project.title
              : projectHeading(
                  project.title,
                  project.roleLabel,
                  roles.map((role) => role.name),
                )
        }
        remediationLessons={remediation.map((x) => x.id)}
        retakeIds={sessions.filter((s) => s.source === 'retake').map((s) => s.id)}
      />
      {children}
    </>
  );
}
