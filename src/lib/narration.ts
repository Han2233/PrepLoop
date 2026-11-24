import { z } from 'zod';
import { lessonStepTarget } from './lesson';
import { interviewIds } from './interviews';

export const voiceNames = {
  'longanlingxin_v3.1': '温柔女声',
  'xunanchuan_v3.1': '沉稳男声',
  'longanhuan_v3.1': '明快女声',
  'longanfengyue_v3.1': '自然女声',
} as const;
export const narrationVoice = z.enum(Object.keys(voiceNames) as (keyof typeof voiceNames)[]);
export const narrationRates = { slow: 0.85, standard: 1, fast: 1.2 } as const;
export const narrationSpeed = z.enum(['slow', 'standard', 'fast']);
export const narrationSettingsSchema = z.strictObject({
  voice: narrationVoice,
  speed: narrationSpeed,
  autoRead: z.boolean(),
});
export type NarrationSettings = z.infer<typeof narrationSettingsSchema>;
export type VoiceOptions = Pick<NarrationSettings, 'voice' | 'speed'>;
export const defaultNarration: NarrationSettings = {
  voice: 'longanlingxin_v3.1',
  speed: 'standard',
  autoRead: false,
};
export type NarrationResult = { saved?: NarrationSettings; error?: string };

export const previewText = '如果 Redis 缓存失效，大量请求同时打到 MySQL，你会如何保护数据库？';
export const narrationRequest = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('preview'), voice: narrationVoice, speed: narrationSpeed }),
  lessonStepTarget.extend({
    kind: z.literal('lesson'),
    /** One sentence of the step narration (O1-23), split by `splitSentences`. */
    sentence: z
      .string()
      .regex(/^(0|[1-9]\d?)$/)
      .optional(),
  }),
  interviewIds.extend({ kind: z.literal('question'), seq: z.string().regex(/^[1-9]\d{0,3}$/) }),
]);
export type NarrationRequest = z.infer<typeof narrationRequest>;
export function narrationUrl(target: NarrationRequest) {
  return '/api/speech/narration?' + new URLSearchParams(target).toString();
}
