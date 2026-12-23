import { randomUUID } from 'node:crypto';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { PageHeader } from '@/components/common/page-header';
import { RefreshWhilePending } from '@/components/common/refresh-while-pending';
import { InterviewSelection } from '@/components/materials/interview-selection';
import { MaterialImport } from '@/components/materials/import-form';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { requireOwner } from '@/server/next/auth';
import { projectOverview } from '@/server/services/projects';
import { getJobStatus } from '@/server/services/jobs';
import {
  materialInterviewQuestions,
  maxMaterialInterviewQuestions,
} from '@/server/services/material-interview';
import { listMaterials } from '@/server/services/personal-materials';
import { personalKeyErrorMessage } from '@/lib/deepseek-key';
import { beginMaterialInterview, retryInterviewMaterial, uploadInterviewMaterial } from './actions';

export default async function MaterialInterviewPage({
  params,
  searchParams,
}: PageProps<'/projects/[projectId]/interviews/material'>) {
  const [{ projectId }, query, ctx] = await Promise.all([params, searchParams, requireOwner()]);
  if (!z.uuid().safeParse(projectId).success) notFound();
  const project = await projectOverview(ctx, projectId);
  if (!project) notFound();
  const materialId = query.material === undefined ? undefined : z.uuid().safeParse(query.material);
  if (materialId && !materialId.success) notFound();
  const detail = materialId
    ? await materialInterviewQuestions(ctx, projectId, materialId.data)
    : null;
  if (materialId && !detail) notFound();
  const job =
    detail?.material.jobId && !detail.material.readyAt
      ? await getJobStatus(ctx, detail.material.jobId)
      : null;
  const failed = job?.status === 'failed' || job?.status === 'cancelled';
  const busy = !!job && !failed;
  const library = detail
    ? []
    : (await listMaterials(ctx)).filter(
        (material) => material.enabled && (!material.projectId || material.projectId === projectId),
      );
  const path = '/projects/' + projectId + '/interviews';

  return (
    <section className="mx-auto grid w-full max-w-2xl gap-4">
      <PageHeader
        eyebrow={
          <Link href={path} className="text-primary hover:underline">
            返回模拟面试
          </Link>
        }
        title="用面经模拟"
        meta={project.project.title}
      />
      {!detail && (
        <>
          <Card variant="raised" className="grid gap-4">
            <MaterialImport action={uploadInterviewMaterial.bind(null, projectId)} interview />
          </Card>
          {!!library.length && (
            <Card className="grid gap-2">
              <h2 className="text-title font-semibold">从已上传的资料选择</h2>
              <ul className="divide-border-subtle divide-y">
                {library.map((material) => (
                  <li key={material.id}>
                    <Link
                      className="text-body hover:bg-muted block py-3"
                      href={path + '/material?material=' + material.id}
                    >
                      {material.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}
      {detail && (
        <Card variant="raised" className="grid gap-3">
          <h2 className="text-title font-semibold">{detail.material.title}</h2>
          {!detail.material.enabled ? (
            <p className="text-meta text-muted-foreground">这份资料已停用。</p>
          ) : detail.questions.length ? (
            <InterviewSelection
              questions={detail.questions.map(({ id, text }) => ({ id, text }))}
              limit={maxMaterialInterviewQuestions}
              action={beginMaterialInterview.bind(
                null,
                projectId,
                randomUUID(),
                detail.material.id,
              )}
            />
          ) : busy ? (
            <p role="status" className="text-meta text-muted-foreground">
              正在识别原题，稍后就能核对题单。
            </p>
          ) : failed ? (
            <>
              <p role="alert" className="text-meta text-muted-foreground">
                {job?.lastError === 'internet_role_required'
                  ? '请使用互联网岗位面经。'
                  : (personalKeyErrorMessage(job?.lastError) ?? '面经整理未完成。')}
              </p>
              {job?.lastError !== 'internet_role_required' && (
                <form action={retryInterviewMaterial.bind(null, projectId, detail.material.id)}>
                  <Button size="sm" type="submit" variant="secondary">
                    重新整理
                  </Button>
                </form>
              )}
            </>
          ) : (
            <p className="text-meta text-muted-foreground">
              没有可直接练习的原题。可以试着粘贴逐题列出的文字。
            </p>
          )}
          <Button asChild variant="ghost" className="w-fit">
            <Link href={path + '/material'}>选择另一份面经</Link>
          </Button>
        </Card>
      )}
      {busy && <RefreshWhilePending />}
    </section>
  );
}
