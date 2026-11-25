import { randomUUID } from 'node:crypto';
import { IntakeComposer } from '@/components/projects/intake-composer';
import { launchPreparation } from './intake-actions';
import { Suspense } from 'react';
import { WorkspaceLoading } from '@/components/common/page-state';
import { Card } from '@/components/ui/card';
import { requireOwner } from '@/server/next/auth';
import { listProjects, projectRoles } from '@/server/services/projects';
import { projectListContext } from '@/server/services/project-next-step';
import { ProjectRow } from './project-row';

export default function ProjectsPage() {
  return (
    <Suspense fallback={<WorkspaceLoading />}>
      <ProjectList />
    </Suspense>
  );
}

async function ProjectList() {
  const ctx = await requireOwner();
  const [projects, roles] = await Promise.all([listProjects(ctx), projectRoles()]);
  // Projects still being planned have no interviews or lessons yet.
  const context = await projectListContext(
    ctx,
    projects.filter((p) => !p.planning).map((p) => p.id),
  );
  return (
    <>
      <IntakeComposer action={launchPreparation.bind(null, randomUUID())} />
      {projects.length > 0 && (
        <>
          <h2 className="text-title font-semibold">继续上次的准备</h2>
          <Card className="p-0">
            <ul className="divide-border-subtle divide-y">
              {projects.map((p) => (
                <li key={p.id}>
                  <ProjectRow
                    project={p}
                    role={
                      p.roleLabel ?? roles.find((r) => r.id === p.roleId)?.name ?? '正在整理方向'
                    }
                    context={context.get(p.id)}
                  />
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
    </>
  );
}
