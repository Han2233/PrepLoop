'use server';

import { revalidatePath } from 'next/cache';
import { narrationSettingsSchema, type NarrationResult } from '@/lib/narration';
import { interviewSettingsFormSchema, type SettingsResult } from '@/lib/interviews';
import { requireOwner } from '@/server/next/auth';
import { saveInterviewSettings, saveNarrationSettings } from '@/server/services/account';

export async function updateInterviewSettings(
  _previous: SettingsResult,
  form: FormData,
): Promise<SettingsResult> {
  const ctx = await requireOwner();
  const input = interviewSettingsFormSchema.safeParse({
    mainQuestionCount: form.get('mainQuestionCount'),
    maxFollowUps: form.get('maxFollowUps'),
  });
  if (!input.success) return { error: '请选择有效的主问题数和追问次数。' };
  await saveInterviewSettings(ctx, input.data);
  revalidatePath('/account');
  return { saved: input.data };
}

export async function updateNarrationSettings(
  _previous: NarrationResult,
  form: FormData,
): Promise<NarrationResult> {
  const ctx = await requireOwner();
  const autoplay = form.get('autoRead');
  const input = narrationSettingsSchema.safeParse({
    voice: form.get('voice'),
    speed: form.get('speed'),
    autoRead: autoplay === null ? false : autoplay === 'on' ? true : autoplay,
  });
  if (!input.success) return { error: '请选择有效的朗读设置。' };
  await saveNarrationSettings(ctx, input.data);
  revalidatePath('/account');
  revalidatePath('/projects/[projectId]/interviews/[interviewId]', 'page');
  return { saved: input.data };
}
