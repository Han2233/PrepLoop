'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { maxDocumentBytes, projectIdSchema, type ProjectFormState } from '@/lib/project-documents';
import { publicError } from '@/server/errors';
import { requireOwner } from '@/server/next/auth';
import { beginIntake, retryIntake } from '@/server/services/project-intake';

export async function launchPreparation(
  id: string,
  _state: ProjectFormState,
  form: FormData,
): Promise<ProjectFormState> {
  const ctx = await requireOwner();
  const raw = form.get('goal');
  if (!projectIdSchema.safeParse(id).success || typeof raw !== 'string' || raw.length > 100000)
    return { errors: { form: '目标与粘贴资料合计最多 10 万字。' } };
  const files = ['resume', 'jd'].map((k) => form.get(k));
  if (
    files.some((f) => typeof f === 'string') ||
    files.reduce<number>((sum, f) => sum + (f instanceof File ? f.size : 0), 0) > maxDocumentBytes
  )
    return { errors: { form: '附件合计最多 5 MiB。' } };
  try {
    const [resume, jd] = files.map((f) => (f instanceof File && f.size ? f : undefined));
    if (!raw.trim() && !resume && !jd)
      return { errors: { form: '请写下目标，或添加简历、岗位描述。' } };
    await beginIntake(ctx, id, { goal: raw.trim() || undefined, resume, jd });
  } catch (error) {
    return { errors: { form: publicError(error).message } };
  }
  revalidatePath('/projects');
  redirect('/projects/' + id);
}
export async function retryPreparationIntake(id: string) {
  await retryIntake(await requireOwner(), id);
  revalidatePath('/projects/' + id);
}
