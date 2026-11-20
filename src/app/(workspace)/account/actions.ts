'use server';

import { revalidatePath } from 'next/cache';
import { interviewSettingsFormSchema, type SettingsResult } from '@/lib/interviews';
import { requireOwner } from '@/server/next/auth';
import { saveInterviewSettings } from '@/server/services/account';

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
