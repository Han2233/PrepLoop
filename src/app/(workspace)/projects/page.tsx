import { FolderOpen, Folders } from 'lucide-react';
import Link from 'next/link';
import { EmptyState } from '@/components/common/page-state';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { requireOwner } from '@/server/next/auth';
import { listProjects } from '@/server/services/projects';

export default async function ProjectsPage() {
  const projects = await listProjects(await requireOwner());
  return (
    <>
      <h1 className="text-heading font-semibold">准备项目</h1>
      <Card>
        {projects.length ? (
          <ul className="divide-border-subtle divide-y">
            {projects.map((project) => (
              <li key={project.id} className="text-body flex items-center gap-3 py-3 font-medium">
                <FolderOpen aria-hidden className="text-muted-foreground size-4 shrink-0" />
                <span className="break-all">{project.title}</span>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={Folders}
            title="还没有准备项目"
            description="每个准备项目对应一个目标岗位，集中保存面试资料和练习记录。"
            action={
              <Button asChild variant="soft">
                <Link href="/#practice">查看练习流程</Link>
              </Button>
            }
          />
        )}
      </Card>
    </>
  );
}
