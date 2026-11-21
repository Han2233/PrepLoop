import { notFound } from 'next/navigation';
import { Card } from '@/components/ui/card';
import { RecordingUploadForm } from '@/components/recordings/upload-form';
import { projectIdSchema } from '@/lib/project-documents';
import { getEnv } from '@/server/env';
import { requireOwner } from '@/server/next/auth';
import { projectOverview } from '@/server/services/projects';
export default async function UploadPage({
  params,
}: PageProps<'/projects/[projectId]/recordings/new'>) {
  const ctx = await requireOwner();
  const id = projectIdSchema.safeParse((await params).projectId);
  if (!id.success) notFound();
  const view = await projectOverview(ctx, id.data);
  if (!view) notFound();
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-4">
      <header className="grid gap-1">
        <p className="text-meta text-muted-foreground">{view.project.title}</p>
        <h1 className="text-heading font-semibold">上传面试录音</h1>
        <p className="text-body text-muted-foreground">
          上传完成后即可离开，稍后从面试记录查看转写。
        </p>
      </header>
      <Card>
        <RecordingUploadForm projectId={id.data} maxBytes={getEnv().MEDIA_MAX_UPLOAD_BYTES} />
      </Card>
    </div>
  );
}
