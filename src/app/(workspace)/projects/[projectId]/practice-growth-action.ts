'use server';

import { refresh } from 'next/cache';
import { projectIdSchema } from '@/lib/project-documents';
import { publicError } from '@/server/errors';
import { requireOwner } from '@/server/next/auth';
import { requestPracticeGrowth } from '@/server/services/practice-growth';

export async function addPracticeQuestions(projectId: string, generationId: string) {
  const ctx = await requireOwner();
  const project = projectIdSchema.safeParse(projectId);
  const generation = projectIdSchema.safeParse(generationId);
  if (!project.success || !generation.success) return { error: '准备路线已变更，请刷新页面。' };
  try {
    await requestPracticeGrowth(ctx, project.data, generation.data);
  } catch (error) {
    return { error: publicError(error).message };
  }
  refresh();
  return {};
}
