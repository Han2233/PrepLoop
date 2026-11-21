import { getEnv } from '../env';

const reviewParams = {
  reasoningEffort: 'high',
  get maxTokens() {
    return getEnv().DEEPSEEK_REVIEW_MAX_TOKENS;
  },
} as const;

export const generationConfig = {
  'planner.intake': { reasoningEffort: 'high', maxTokens: 16384 },
  'planner.prepare': { reasoningEffort: 'low', maxTokens: 8192 },
  'interview.question': { reasoningEffort: 'high', maxTokens: 2048 },
  'interview.follow_up': { reasoningEffort: 'high', maxTokens: 2048 },
  'review.supplement': reviewParams,
  'review.generate': reviewParams,
  'review.verify': reviewParams,
  'review.direct_baseline': reviewParams,
  'lesson.generate': { reasoningEffort: 'high', maxTokens: 24576 },
  'tutor.chat': { reasoningEffort: 'high', maxTokens: 2048 },
  'tutor.practice': { reasoningEffort: 'low', maxTokens: 2048 },
  'smoke.json': { reasoningEffort: 'low', maxTokens: 512 },
} as const;
export type LlmPurpose = keyof typeof generationConfig;

export function generationParams(purpose: LlmPurpose, format: 'json_object' | 'text') {
  return { ...generationConfig[purpose], thinking: 'enabled' as const, responseFormat: format };
}
export type GenerationParams = ReturnType<typeof generationParams>;
