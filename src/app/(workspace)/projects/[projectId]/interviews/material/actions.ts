'use server';

import { revalidatePath } from 'next/cache';
import { notFound, redirect } from 'next/navigation';
import { z } from 'zod';
import { interviewPath } from '@/lib/interviews';
import { maxDocumentBytes } from '@/lib/project-documents';
import type { MaterialFormState } from '@/lib/personal-materials';
import { publicError } from '@/server/errors';
import { requireOwner } from '@/server/next/auth';
import { projectOverview } from '@/server/services/projects';
import {
  materialInterviewSelection,
  maxMaterialInterviewQuestions,
  startMaterialInterview,
} from '@/server/services/material-interview';
import { importMaterial, retryMaterial } from '@/server/services/personal-materials';

const pagePath = (projectId: string) => '/projects/' + projectId + '/interviews/material';

async function authorizeProject(id: string) {
  const ctx = await requireOwner();
  const parsed = z.uuid().safeParse(id);
  if (!parsed.success || !(await projectOverview(ctx, parsed.data))) notFound();
  return ctx;
}

export async function uploadInterviewMaterial(
  projectId: string,
  _state: MaterialFormState,
  form: FormData,
): Promise<MaterialFormState> {
  const ctx = await authorizeProject(projectId);
  const file = form.get('file');
  const text = form.get('text');
  if (file instanceof File && file.size > maxDocumentBytes)
    return { error: '请选择 5 MiB 以内的文件。' };
  const input =
    file instanceof File && file.size
      ? file
      : typeof text === 'string' && text.trim()
        ? text
        : null;
  if (!input) return { error: '请上传一个文件或粘贴面经。' };
  let materialId: string;
  try {
    materialId = await importMaterial(ctx, input);
  } catch (error) {
    return { error: publicError(error).message };
  }
  revalidatePath('/account/materials');
  redirect(pagePath(projectId) + '?material=' + materialId);
}

export async function retryInterviewMaterial(projectId: string, materialId: string) {
  const ctx = await authorizeProject(projectId);
  if (!z.uuid().safeParse(materialId).success) notFound();
  await retryMaterial(ctx, materialId, projectId);
  revalidatePath(pagePath(projectId));
}

export async function beginMaterialInterview(
  projectId: string,
  interviewId: string,
  materialId: string,
  _prior: MaterialFormState,
  form: FormData,
): Promise<MaterialFormState> {
  const ctx = await authorizeProject(projectId);
  const input = materialInterviewSelection.safeParse({
    projectId,
    interviewId,
    materialId,
    itemIds: form.getAll('question'),
  });
  if (!input.success)
    return { error: '请选择 1 至 ' + maxMaterialInterviewQuestions + ' 道原题。' };
  try {
    await startMaterialInterview(ctx, input.data);
  } catch (error) {
    const message = publicError(error);
    return {
      error: message.code === 'not_found' ? '所选题目已变更，请刷新后重新核对。' : message.message,
    };
  }
  revalidatePath('/interviews');
  revalidatePath('/projects/' + projectId + '/interviews');
  redirect(interviewPath(projectId, interviewId));
}
