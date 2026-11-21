'use server';
import { revalidatePath } from 'next/cache';
import { notFound } from 'next/navigation';
import { supplementText } from '@/lib/fact-supplement';
import { reviewPath } from '@/lib/review-detail';
import { publicError } from '@/server/errors';
import { requireOwner } from '@/server/next/auth';
import {
  addSupplement,
  retrySupplement,
  type SupplementTarget,
} from '@/server/services/fact-supplements';

export async function saveNote(target: SupplementTarget, _previous: string, form: FormData) {
  const ctx = await requireOwner();
  const text = supplementText.safeParse(form.get('text'));
  if (!text.success) return '请填写 1 到 2000 字的补充说明。';
  try {
    await addSupplement(ctx, target, text.data);
  } catch (error) {
    const issue = publicError(error);
    if (issue.status === 404) notFound();
    return issue.message;
  }
  revalidatePath(reviewPath(target.projectId, target.reviewId));
  return '';
}
export async function retryNote(target: SupplementTarget) {
  const ctx = await requireOwner();
  try {
    await retrySupplement(ctx, target);
  } catch (error) {
    if (publicError(error).status === 404) notFound();
    throw error;
  }
  revalidatePath(reviewPath(target.projectId, target.reviewId));
}
