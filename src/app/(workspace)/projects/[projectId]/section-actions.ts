'use server';

import { refresh } from 'next/cache';
import { requireOwner } from '@/server/next/auth';
import { requestSection } from '@/server/services/preparation-sections';

export async function prioritizePreparationSection(
  projectId: string,
  generationId: string,
  index: number,
) {
  await requestSection(await requireOwner(), projectId, generationId, index);
  refresh();
}
