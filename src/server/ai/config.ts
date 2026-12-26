import { getEnv } from '../env';

const reviewParams = {
  reasoningEffort: 'high',
  get maxTokens() {
    return getEnv().DEEPSEEK_REVIEW_MAX_TOKENS;
  },
} as const;

export const generationConfig = {
  'account.verify_key': { reasoningEffort: 'low', maxTokens: 1 },
  'planner.organize_material': { reasoningEffort: 'high', maxTokens: 16384 },
  'planner.match_material': { reasoningEffort: 'high', maxTokens: 4096 },
  'planner.match': { reasoningEffort: 'high', maxTokens: 8192 },
  'planner.role_scope': { reasoningEffort: 'low', maxTokens: 2048 },
  'planner.outline': { reasoningEffort: 'low', maxTokens: 8192 },
  'planner.expand_section': { reasoningEffort: 'low', maxTokens: 8192 },
  'planner.grow_practice': { reasoningEffort: 'low', maxTokens: 8192 },
  'planner.check_practice': { reasoningEffort: 'low', maxTokens: 8192 },
  'planner.audit_sections': { reasoningEffort: 'low', maxTokens: 8192 },
  'planner.intake': { reasoningEffort: 'high', maxTokens: 16384 },
  'planner.prepare': { reasoningEffort: 'low', maxTokens: 8192 },
  'planner.rank_actions': { reasoningEffort: 'low', maxTokens: 4096 },
  'interview.question': { reasoningEffort: 'high', maxTokens: 4096 },
  'interview.check_material': { reasoningEffort: 'low', maxTokens: 2048 },
  'interview.follow_up': { reasoningEffort: 'low', maxTokens: 2048 },
  'interview.closing': { reasoningEffort: 'low', maxTokens: 2048 },
  'review.supplement': reviewParams,
  'review.generate': reviewParams,
  'review.verify': reviewParams,
  'review.direct_baseline': reviewParams,
  'lesson.select_sources': { reasoningEffort: 'low', maxTokens: 4096 },
  'lesson.plan': { reasoningEffort: 'low', maxTokens: 8192 },
  'lesson.extra_practice': { reasoningEffort: 'high', maxTokens: 8192 },
  'lesson.check_choice': { reasoningEffort: 'high', maxTokens: 8192 },
  'lesson.solve_choice': { reasoningEffort: 'high', maxTokens: 8192 },
  'lesson.transfer': { reasoningEffort: 'high', maxTokens: 8192 },
  'lesson.generate': { reasoningEffort: 'low', maxTokens: 24576 },
  'lesson.opening': { reasoningEffort: 'low', maxTokens: 8192 },
  'lesson.audit_opening': { reasoningEffort: 'high', maxTokens: 12288 },
  'lesson.audit': { reasoningEffort: 'high', maxTokens: 49152 },
  'lesson.listen': { reasoningEffort: 'low', maxTokens: 6144 },
  'lesson.challenge': { reasoningEffort: 'high', maxTokens: 24576 },
  'lesson.patch': { reasoningEffort: 'low', maxTokens: 4096 },
  'lesson.revise': { reasoningEffort: 'low', maxTokens: 24576 },
  'lesson.widget': { reasoningEffort: 'low', maxTokens: 32768 },
  'tutor.ground': { reasoningEffort: 'high', maxTokens: 8192 },
  'tutor.chat': { reasoningEffort: 'high', maxTokens: 8192 },
  'tutor.practice': { reasoningEffort: 'low', maxTokens: 2048 },
  'smoke.json': { reasoningEffort: 'low', maxTokens: 512 },
} as const;
export type LlmPurpose = keyof typeof generationConfig;

export function generationParams(
  purpose: LlmPurpose,
  format: 'json_object' | 'text',
  promptId?: string,
) {
  return {
    ...generationConfig[purpose],
    ...(purpose === 'interview.question' &&
      promptId?.startsWith('interview.question.session') && { reasoningEffort: 'low' as const }),
    ...(purpose === 'review.verify' &&
      (promptId === 'review.material_boundary' || promptId === 'review.requirements') && {
        reasoningEffort: 'low' as const,
        maxTokens: Math.min(
          generationConfig[purpose].maxTokens,
          promptId === 'review.requirements' ? 8192 : getEnv().DEEPSEEK_MATERIAL_MAX_TOKENS,
        ),
      }),
    thinking: 'enabled' as const,
    responseFormat: format,
  };
}
export type GenerationParams = ReturnType<typeof generationParams>;
