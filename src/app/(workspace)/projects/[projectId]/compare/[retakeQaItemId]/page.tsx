import { AnswerComparison } from '@/components/review/answer-comparison';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requireOwner } from '@/server/next/auth';
import { answerComparison } from '@/server/services/retakes';
const ids = z.object({ projectId: z.uuid(), retakeQaItemId: z.uuid() });
const query = z.object({ review: z.uuid().optional() });

export default async function ComparePage({
  params,
  searchParams,
}: PageProps<'/projects/[projectId]/compare/[retakeQaItemId]'>) {
  const ctx = await requireOwner();
  const parsed = ids.safeParse(await params),
    search = query.safeParse(await searchParams);
  if (!parsed.success || !search.success) notFound();
  const { projectId, retakeQaItemId } = parsed.data;
  const view = await answerComparison(ctx, projectId, retakeQaItemId, search.data.review);
  if (!view) notFound();
  return <AnswerComparison projectId={projectId} view={view} />;
}
