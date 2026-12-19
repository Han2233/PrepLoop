import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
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
  const [overview, roles, sessions, remediation] = await Promise.all([
    projectOverview(ctx, id.data),
    projectRoles(),
    listInterviews(ctx, id.data),
    remediationLessonIds(ctx, id.data),
  ]);
  if (!overview) notFound();
  const { project } = overview;
  return (
    <>
      <PracticePath
        home={'/projects/' + id.data}
        title={
          project.intakeGoal === null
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
