import { BriefcaseBusiness, FileText, Plus } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ProjectDate } from '@/components/projects/document-meta';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { documentKinds, documentLabels, projectIdSchema } from '@/lib/project-documents';
import { requireOwner } from '@/server/next/auth';
import { preparationView } from '@/server/services/prep-checklists';
import { projectOverview, projectRoles } from '@/server/services/projects';
import { PrepChecklistPanel } from './prep-checklist';

export default async function ProjectPage({ params }: PageProps<'/projects/[projectId]'>) {
  const ctx = await requireOwner();
  const id = projectIdSchema.safeParse((await params).projectId);
  if (!id.success) notFound();
  const [overview, roles] = await Promise.all([projectOverview(ctx, id.data), projectRoles()]);
  if (!overview) notFound();
  const { project, documents } = overview;
  const role = roles.find((entry) => entry.id === project.roleId);
  const preparation = await preparationView(ctx, project, role?.version);
  return (
    <>
      <header className="grid gap-1">
        <h1 className="text-heading font-semibold wrap-anywhere">{project.title}</h1>
        <p className="text-meta text-muted-foreground">
          {role?.name ?? project.roleId} ·{' '}
          {role && role.version !== project.roleConfigVersion ? '建项时岗位配置' : '岗位配置'}{' '}
          {project.roleConfigVersion}
        </p>
      </header>
      <div className="grid items-stretch gap-4 lg:grid-cols-2">
        {documentKinds.map((kind) => {
          const document = documents.find((d) => d.kind === kind);
          const label = documentLabels[kind];
          const Icon = kind === 'resume' ? FileText : BriefcaseBusiness;
          const path = '/projects/' + project.id + '/documents/' + kind;
          return (
            <Card key={kind} className="flex min-w-0 flex-col gap-4">
              <div className="flex items-center gap-3">
                <span className="bg-muted text-muted-foreground grid size-10 shrink-0 place-items-center rounded-full">
                  <Icon aria-hidden className="size-5" />
                </span>
                <div className="grid gap-0.5">
                  <h2 className="text-title font-semibold">{label}</h2>
                  <p className="text-caption text-subtle-foreground">
                    {document ? (
                      <>
                        当前版本 V{document.versionNo} · <ProjectDate date={document.createdAt} />
                      </>
                    ) : (
                      '尚未添加'
                    )}
                  </p>
                </div>
              </div>
              <p className="text-body text-muted-foreground line-clamp-3 wrap-anywhere whitespace-pre-line">
                {document
                  ? document.preview
                  : kind === 'resume'
                    ? '添加用于这个岗位的简历，可随时保存新的版本。'
                    : '保存目标职位的职责与要求，方便准备时对照。'}
              </p>
              <div className="mt-auto flex flex-wrap gap-2">
                <Button asChild variant={document ? 'secondary' : 'soft'} size="sm">
                  <Link href={path}>
                    {!document && <Plus aria-hidden />}
                    {(document ? '查看' : '添加') + label}
                  </Link>
                </Button>
                {document && (
                  <Button asChild variant="ghost" size="sm">
                    <Link href={path + '?edit=1'} aria-label={'更新' + label}>
                      更新版本
                    </Link>
                  </Button>
                )}
              </div>
            </Card>
          );
        })}
      </div>
      <PrepChecklistPanel
        view={preparation}
        projectId={project.id}
        resumeId={project.currentResumeId}
        jdId={project.currentJdId}
        roleVersion={role?.version}
      />
    </>
  );
}
