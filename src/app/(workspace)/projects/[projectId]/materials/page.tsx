import { BriefcaseBusiness, FileText, Plus, Target } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/common/page-header';
import { ProjectDate } from '@/components/projects/document-meta';
import { documentPath, IntakeDocumentsReview } from '@/components/projects/intake-documents-review';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { documentKinds, documentLabels, projectIdSchema } from '@/lib/project-documents';
import { requireOwner } from '@/server/next/auth';
import { intakeDocuments } from '@/server/services/project-intake';
import { projectOverview } from '@/server/services/projects';

export default async function ProjectMaterialsPage({
  params,
}: PageProps<'/projects/[projectId]/materials'>) {
  const ctx = await requireOwner();
  const id = projectIdSchema.safeParse((await params).projectId);
  if (!id.success) notFound();
  const overview = await projectOverview(ctx, id.data);
  if (!overview) notFound();
  const { project, documents } = overview;
  const intake = await intakeDocuments(ctx, project);
  return (
    <div className="@container grid gap-5">
      <PageHeader
        title="项目资料"
        actions={
          <Button asChild variant="ghost">
            <Link href="/account/materials">我的面试资料</Link>
          </Button>
        }
      />
      <div className="grid items-start gap-5 @[580px]:grid-cols-[minmax(12rem,2fr)_minmax(0,3fr)]">
        <Card className="grid gap-3">
          <h2 className="text-title flex items-center gap-2 font-semibold">
            <Target aria-hidden className="text-primary size-5" />
            最初的准备目标
          </h2>
          <p className="text-body wrap-anywhere whitespace-pre-wrap">
            {project.intakeGoal || '尚未填写准备目标'}
          </p>
        </Card>
        <section className="grid gap-4" aria-label="简历与岗位描述">
          {documentKinds.map((kind) => {
            const document = documents.find((d) => d.kind === kind);
            const label = documentLabels[kind];
            const Icon = kind === 'resume' ? FileText : BriefcaseBusiness;
            const path = documentPath(project.id, kind);
            const fromGoal = intake?.states[kind] === 'from_goal';
            const unrecognized = !document && intake?.goalMayContain;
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
                          {fromGoal && '摘自目标 · '}当前版本 V{document.versionNo} ·{' '}
                          <ProjectDate date={document.createdAt} />
                        </>
                      ) : unrecognized ? (
                        '目标中未识别'
                      ) : (
                        '尚未添加'
                      )}
                    </p>
                  </div>
                </div>
                <p className="text-body text-muted-foreground line-clamp-3 wrap-anywhere whitespace-pre-line">
                  {document
                    ? document.preview
                    : unrecognized
                      ? '目标里如果粘贴过' + label + '，可以从原文补存。'
                      : kind === 'resume'
                        ? '添加用于这个岗位的简历，可随时保存新的版本。'
                        : '保存目标职位的职责与要求，方便准备时对照。'}
                </p>
                <div className="mt-auto flex flex-wrap gap-2">
                  {unrecognized && (
                    <Button asChild variant="soft" size="sm">
                      <Link href={path + '?from=goal'}>从目标原文补存</Link>
                    </Button>
                  )}
                  <Button
                    asChild
                    variant={document ? 'secondary' : unrecognized ? 'ghost' : 'soft'}
                    size="sm"
                  >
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
          {intake?.needsReview && (
            <details
              id="check-project-materials"
              className="rounded-item border-card-border bg-card scroll-mt-4 border"
            >
              <summary className="text-meta cursor-pointer px-4 py-3 font-medium">
                核对准备目标中提取的资料
              </summary>
              <IntakeDocumentsReview
                projectId={project.id}
                states={intake.states}
                goalMayContain={intake.goalMayContain}
                documents={documents}
              />
            </details>
          )}
        </section>
      </div>
    </div>
  );
}
