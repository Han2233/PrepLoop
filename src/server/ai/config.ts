const reviewParams = { reasoningEffort: 'high', maxTokens: 4096 } as const;

export const generationConfig = {
  'planner.prepare': { reasoningEffort: 'high', maxTokens: 4096 },
  'interview.question': { reasoningEffort: 'high', maxTokens: 2048 },
  'interview.follow_up': { reasoningEffort: 'high', maxTokens: 2048 },
  'review.generate': reviewParams,
  'review.verify': reviewParams,
  'review.direct_baseline': reviewParams,
  'lesson.generate': { reasoningEffort: 'high', maxTokens: 8192 },
  'tutor.chat': { reasoningEffort: 'high', maxTokens: 2048 },
  'smoke.json': { reasoningEffort: 'low', maxTokens: 512 },
} as const;
export type LlmPurpose = keyof typeof generationConfig;

export function generationParams(purpose: LlmPurpose, format: 'json_object' | 'text') {
  return { ...generationConfig[purpose], thinking: 'enabled' as const, responseFormat: format };
}
export type GenerationParams = ReturnType<typeof generationParams>;
