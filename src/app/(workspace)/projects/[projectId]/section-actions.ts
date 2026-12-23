'use server';

import { refresh } from 'next/cache';
import { requireOwner } from '@/server/next/auth';
import { flagPublicCard } from '@/server/services/card-feedback';
import { requestSection } from '@/server/services/preparation-sections';

export async function prioritizePreparationSection(
  projectId: string,
  generationId: string,
  index: number,
) {
  await requestSection(await requireOwner(), projectId, generationId, index);
  refresh();
}

export async function reportCard(id: string, version: number, _state: string, form: FormData) {
  await requireOwner();
  try {
    return (await flagPublicCard({ id, version, category: form.get('category') }))
      ? '已提交，等待复核'
      : '这张题卡已更新或停用';
  } catch {
    return '反馈未保存，请稍后再试';
  }
}
