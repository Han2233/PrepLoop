'use server';

import { revalidatePath } from 'next/cache';
import { maxDocumentBytes, projectIdSchema } from '@/lib/project-documents';
import type { IntakeLaunchResult } from '@/components/projects/intake-draft';
import { publicError } from '@/server/errors';
import { requireOwner } from '@/server/next/auth';
import { savePersonalDeepSeekKey } from '@/server/services/deepseek-keys';
import { beginIntake, retryIntake } from '@/server/services/project-intake';

export async function launchPreparation(
  ownerId: string,
  fallbackId: string,
  form: FormData,
): Promise<IntakeLaunchResult> {
  const ctx = await requireOwner();
  if (ctx.ownerId !== ownerId) return { error: '登录账户已切换，请刷新后继续。' };
  const { data: id } = projectIdSchema.safeParse(form.get('requestId') ?? fallbackId);
  const raw = form.get('goal');
  if (!id || typeof raw !== 'string' || raw.length > 100000)
    return { error: '目标与粘贴资料合计最多 10 万字。' };
  const files = ['resume', 'jd'].map((k) => form.get(k));
  if (
    files.some((f) => typeof f === 'string') ||
    files.reduce<number>((sum, f) => sum + (f instanceof File ? f.size : 0), 0) > maxDocumentBytes
  )
    return { error: '附件合计最多 5 MiB。' };
  try {
    const [resume, jd] = files.map((f) => (f instanceof File && f.size ? f : undefined));
    if (!raw.trim() && !resume && !jd) return { error: '请写下目标，或添加简历、岗位描述。' };
    await beginIntake(ctx, id, { goal: raw.trim() || undefined, resume, jd });
  } catch (error) {
    const { code, message } = publicError(error);
    return { error: message, requiresKey: code === 'deepseek_key_required' };
  }
  revalidatePath('/projects');
  return { projectId: id };
}

export async function setPreparationKey(
  ownerId: string,
  _previous: { error?: string; message?: string },
  form: FormData,
) {
  const ctx = await requireOwner();
  if (ctx.ownerId !== ownerId) return { error: '登录账户已切换，请刷新后继续。' };
  if (form.get('intent') !== 'save') return { error: '请选择保存 Key。' };
  try {
    await savePersonalDeepSeekKey(ctx, form.get('apiKey'));
  } catch (error) {
    return { error: publicError(error).message };
  }
  revalidatePath('/account');
  return { message: '已验证并保存个人 Key。' };
}
export async function retryPreparationIntake(id: string) {
  await retryIntake(await requireOwner(), id);
  revalidatePath('/projects/' + id, 'layout');
}
