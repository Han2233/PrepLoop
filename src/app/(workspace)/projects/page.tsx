import { randomUUID } from 'node:crypto';
import { IntakeComposer } from '@/components/projects/intake-composer';
import { launchPreparation } from './intake-actions';
import { ChevronRight, FolderOpen } from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';
import { WorkspaceLoading } from '@/components/common/page-state';
import { ProjectDate } from '@/components/projects/document-meta';
import { Card } from '@/components/ui/card';
import { requireOwner } from '@/server/next/auth';
import { listProjects, projectRoles } from '@/server/services/projects';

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
                  <Link
                    href={'/projects/' + p.id}
                    className="group hover:bg-muted focus-visible:ring-ring rounded-item flex min-w-0 items-center gap-4 px-5 py-4 focus-visible:ring-2"
                  >
                    <span className="bg-muted text-muted-foreground flex size-10 shrink-0 items-center justify-center rounded-full">
                      <FolderOpen aria-hidden className="size-5" />
                    </span>
                    <div className="grid min-w-0 flex-1 gap-1">
                      <span className="text-title font-semibold wrap-anywhere group-hover:underline">
                        {p.title}
                      </span>
                      <span className="text-meta text-muted-foreground">
                        {p.roleLabel ??
                          roles.find((r) => r.id === p.roleId)?.name ??
                          '正在整理方向'}
                      </span>
                      <span className="text-caption text-subtle-foreground">
                        更新于 <ProjectDate date={p.updatedAt} />
                      </span>
                    </div>
                    <ChevronRight aria-hidden className="text-subtle-foreground size-4 shrink-0" />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
    </>
  );
}
