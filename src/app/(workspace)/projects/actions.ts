'use server';

import { revalidatePath } from 'next/cache';
import { notFound, redirect } from 'next/navigation';
import { z } from 'zod';
import {
  documentInputSchema,
  documentKindSchema,
  projectIdSchema,
  projectInputSchema,
  type ProjectFormState,
} from '@/lib/project-documents';
import { publicError } from '@/server/errors';
import { logEvent } from '@/server/logger';
import { requireOwner } from '@/server/next/auth';
import { requestPreparation } from '@/server/services/prep-checklists';
import { saveProjectDocument } from '@/server/services/project-documents';
import { createProject } from '@/server/services/projects';

const preparationInput = z.strictObject({
  projectId: projectIdSchema,
  resumeId: projectIdSchema,
  jdId: projectIdSchema,
  roleConfigVersion: z.string().min(1),
  retryId: projectIdSchema.optional(),
});
export async function generatePreparation(
  input: z.input<typeof preparationInput>,
  _state: ProjectFormState,
): Promise<ProjectFormState> {
  const ctx = await requireOwner();
  const parsed = preparationInput.safeParse(input);
  if (!parsed.success) notFound();
  const { projectId, retryId, ...expected } = parsed.data;
  try {
    await requestPreparation(ctx, projectId, expected, retryId);
  } catch (error) {
    const { code, message, status } = publicError(error);
    if (code === 'project_not_found') notFound();
    if (status >= 500)
      logEvent({ event: 'request.failed', operation: 'project.preparation.generate', code });
    return { errors: { form: message } };
  }
  revalidatePath('/projects/' + projectId);
  return {};
}

export async function newProject(
  id: string,
  _state: ProjectFormState,
  form: FormData,
): Promise<ProjectFormState> {
  const ctx = await requireOwner();
  const input = projectInputSchema.safeParse({
    title: form.get('title'),
    roleId: form.get('roleId') ?? '',
  });
  if (!input.success) {
    const fields = z.flattenError(input.error).fieldErrors;
    return {
      errors: { title: fields.title?.[0], roleId: fields.roleId ? '请选择岗位方向。' : undefined },
    };
  }
  if (!projectIdSchema.safeParse(id).success) notFound();
  try {
    await createProject(ctx, id, input.data);
  } catch (error) {
    const { code, message, status } = publicError(error);
    if (code === 'project_not_found') notFound();
    if (status >= 500) logEvent({ event: 'request.failed', operation: 'project.create', code });
    return { errors: code === 'role_unavailable' ? { roleId: message } : { form: message } };
  }
  revalidatePath('/projects');
  revalidatePath('/projects/new');
  redirect('/projects/' + id);
}

export async function saveDocument(
  projectId: string,
  kind: string,
  id: string,
  _state: ProjectFormState,
  form: FormData,
): Promise<ProjectFormState> {
  const ctx = await requireOwner();
  const parsedKind = documentKindSchema.safeParse(kind);
  if (
    !projectIdSchema.safeParse(projectId).success ||
    !projectIdSchema.safeParse(id).success ||
    !parsedKind.success
  )
    notFound();
  const mode = form.get('mode');
  const input = documentInputSchema.safeParse({
    mode,
    text: form.get('text'),
    file: form.get('file'),
  });
  if (!input.success) {
    const field = mode === 'text' ? 'text' : mode === 'file' ? 'file' : 'form';
    return {
      errors: {
        [field]: field === 'form' ? '请选择资料输入方式。' : input.error.issues[0]?.message,
      },
    };
  }
  try {
    await saveProjectDocument(ctx, projectId, parsedKind.data, id, input.data);
  } catch (error) {
    const { code, message, status } = publicError(error);
    if (code === 'project_not_found') notFound();
    if (status >= 500)
      logEvent({ event: 'request.failed', operation: 'project.document.save', code });
    const field = code.startsWith('document_') ? 'file' : 'form';
    return { errors: { [field]: message } };
  }
  const home = '/projects/' + projectId;
  const path = home + '/documents/' + parsedKind.data;
  revalidatePath('/projects');
  revalidatePath(home);
  revalidatePath(path);
  redirect(path + '?version=' + id);
}
