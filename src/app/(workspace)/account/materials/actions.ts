'use server';

import { interviewPath } from '@/lib/interviews';
import { startInterview } from '@/server/services/interviews';
import { revalidatePath } from 'next/cache';
import { notFound, redirect } from 'next/navigation';
import { z } from 'zod';
import { focusSchema, materialKindSchema, type MaterialFormState } from '@/lib/personal-materials';
import { maxDocumentBytes } from '@/lib/project-documents';
import { AppError, publicError } from '@/server/errors';
import { requireOwner } from '@/server/next/auth';
import {
  addMaterialTopic,
  prepareFromMaterial,
  importMaterial,
  retryMaterial,
  updateMaterial,
  updateMaterialItem,
} from '@/server/services/personal-materials';

export async function uploadMaterial(
  _state: MaterialFormState,
  form: FormData,
): Promise<MaterialFormState> {
  const ctx = await requireOwner();
  const file = form.get('file'),
    text = form.get('text');
  if (file instanceof File && file.size > maxDocumentBytes)
    return { error: '请选择 5 MiB 以内的文件。' };
  const input =
    file instanceof File && file.size
      ? file
      : typeof text === 'string' && text.trim()
        ? text
        : null;
  if (!input) return { error: '请选择一个文件，或粘贴资料正文。' };
  let id: string;
  try {
    id = await importMaterial(ctx, input);
  } catch (error) {
    return { error: publicError(error).message };
  }
  revalidatePath('/account/materials');
  redirect('/account/materials/' + id);
}

export async function retryImport(id: string) {
  const ctx = await requireOwner();
  if (!z.uuid().safeParse(id).success) notFound();
  try {
    await retryMaterial(ctx, id);
  } catch (error) {
    if (error instanceof AppError && error.code === 'not_found') notFound();
    throw error;
  }
  revalidatePath('/account/materials/' + id);
}
export async function saveMaterialOptions(
  id: string,
  _state: MaterialFormState,
  form: FormData,
): Promise<MaterialFormState> {
  const ctx = await requireOwner();
  const data = z
    .object({
      id: z.uuid(),
      project: z.union([z.literal(''), z.uuid()]),
      enabled: z.enum(['on']).nullable(),
    })
    .safeParse({ id, project: form.get('project'), enabled: form.get('enabled') });
  if (!data.success) return { error: '请选择一个可用的项目。' };
  try {
    await updateMaterial(ctx, id, data.data.enabled === 'on', data.data.project || null);
  } catch (e) {
    return { error: publicError(e).message };
  }
  revalidatePath('/account/materials');
  revalidatePath('/account/materials/' + id);
  return { saved: true };
}
export async function saveItem(
  id: string,
  _state: MaterialFormState,
  form: FormData,
): Promise<MaterialFormState> {
  const ctx = await requireOwner();
  const data = z
    .object({
      id: z.uuid(),
      focus: focusSchema,
      kind: materialKindSchema,
      enabled: z.enum(['on']).nullable(),
    })
    .safeParse({
      id,
      focus: form.get('focus'),
      kind: form.get('kind'),
      enabled: form.get('enabled'),
    });
  if (!data.success) return { error: '请核对类型，考点需填写 2 到 220 个字。' };
  try {
    const { focus, kind, enabled } = data.data;
    await updateMaterialItem(ctx, id, { focus, kind, enabled: enabled === 'on' });
  } catch (e) {
    return { error: publicError(e).message };
  }
  revalidatePath('/account/materials/[materialId]', 'page');
  return { saved: true };
}

export async function addToPractice(itemId: string, form: FormData) {
  const ctx = await requireOwner();
  const input = z
    .object({ itemId: z.uuid(), projectId: z.uuid(), attempt: z.uuid().nullable() })
    .safeParse({ itemId, projectId: form.get('projectId'), attempt: form.get('attempt') });
  if (!input.success) notFound();
  try {
    const skillId = await addMaterialTopic(ctx, input.data.projectId, itemId);
    if (input.data.attempt)
      await startInterview(ctx, input.data.projectId, input.data.attempt, { skillId });
  } catch (error) {
    if (error instanceof AppError && error.code === 'not_found') notFound();
    if (publicError(error).code === 'internet_role_required')
      redirect('/projects/' + input.data.projectId + '/interviews?notice=internet-role');
    throw error;
  }
  revalidatePath('/projects/' + input.data.projectId);
  if (input.data.attempt) {
    revalidatePath('/interviews');
    redirect(interviewPath(input.data.projectId, input.data.attempt));
  }
  redirect('/projects/' + input.data.projectId + '#personal-topics');
}

export async function prepareAroundItem(projectId: string, itemId: string, materialId: string) {
  const ctx = await requireOwner();
  if (!z.tuple([z.uuid(), z.uuid(), z.uuid()]).safeParse([projectId, itemId, materialId]).success)
    notFound();
  try {
    await prepareFromMaterial(ctx, projectId, itemId);
  } catch (error) {
    if (error instanceof AppError && error.code === 'not_found') notFound();
    if (error instanceof AppError && error.code === 'deepseek_key_required')
      redirect('/account#deepseek-key');
    if (publicError(error).code === 'internet_role_required')
      redirect('/account/materials/' + materialId + '?notice=internet-role&item=' + itemId);
    throw error;
  }
  revalidatePath('/projects');
  redirect('/projects/' + projectId + '?practice=' + itemId);
}
