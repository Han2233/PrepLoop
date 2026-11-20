import { ChevronRight, FolderOpen, Folders, Plus } from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';
import { EmptyState, WorkspaceLoading } from '@/components/common/page-state';
import { ProjectDate } from '@/components/projects/document-meta';
import { Button } from '@/components/ui/button';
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
  const create = (
    <Button asChild>
      <Link href="/projects/new">
        <Plus aria-hidden />
        新建项目
      </Link>
    </Button>
  );
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-heading font-semibold">准备项目</h1>
        {projects.length > 0 && create}
      </div>
      {projects.length ? (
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
                      {roles.find((r) => r.id === p.roleId)?.name ?? p.roleId} ·{' '}
                      {p.currentResumeId ? '已添加简历' : '待添加简历'} ·{' '}
                      {p.currentJdId ? '已添加岗位描述' : '待添加岗位描述'}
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
      ) : (
        <Card>
          <EmptyState
            icon={Folders}
            title="还没有准备项目"
            description="为目标岗位建一个项目，保存这一轮求职使用的简历和岗位描述。"
            action={create}
          />
        </Card>
      )}
    </>
  );
}
