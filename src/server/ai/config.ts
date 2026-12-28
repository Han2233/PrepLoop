import { getEnv } from '../env';

export type ThinkingMode = 'enabled' | 'disabled';
export type ReasoningEffort = 'low' | 'high';
export type ResponseFormat = 'json_object' | 'text';

type EnabledConfig = {
  readonly thinking: 'enabled';
  readonly reasoningEffort: ReasoningEffort;
  readonly maxTokens: number;
};

type DisabledConfig = {
  readonly thinking: 'disabled';
  readonly maxTokens: number;
};

type PurposeConfig = EnabledConfig | DisabledConfig;

const reviewParams: EnabledConfig = {
  thinking: 'enabled',
  reasoningEffort: 'high',
  get maxTokens() {
    return getEnv().DEEPSEEK_REVIEW_MAX_TOKENS;
  },
};

export const generationConfig = {
  'account.verify_key': { thinking: 'disabled', maxTokens: 1 },
  'planner.organize_material': { thinking: 'enabled', reasoningEffort: 'high', maxTokens: 16384 },
  'planner.match_material': { thinking: 'enabled', reasoningEffort: 'high', maxTokens: 4096 },
  'planner.match': { thinking: 'enabled', reasoningEffort: 'high', maxTokens: 8192 },
  'planner.role_scope': { thinking: 'disabled', maxTokens: 2048 },
  'planner.outline': { thinking: 'disabled', maxTokens: 8192 },
  'planner.expand_section': { thinking: 'enabled', reasoningEffort: 'low', maxTokens: 8192 },
  'planner.grow_practice': { thinking: 'enabled', reasoningEffort: 'low', maxTokens: 8192 },
  'planner.check_practice': { thinking: 'enabled', reasoningEffort: 'low', maxTokens: 8192 },
  'planner.audit_sections': { thinking: 'enabled', reasoningEffort: 'low', maxTokens: 8192 },
  'planner.intake': { thinking: 'enabled', reasoningEffort: 'high', maxTokens: 16384 },
  'planner.prepare': { thinking: 'enabled', reasoningEffort: 'low', maxTokens: 8192 },
  'planner.rank_actions': { thinking: 'enabled', reasoningEffort: 'low', maxTokens: 4096 },
  'interview.question': { thinking: 'disabled', maxTokens: 4096 },
  'interview.check_material': { thinking: 'enabled', reasoningEffort: 'low', maxTokens: 2048 },
  'interview.follow_up': { thinking: 'disabled', maxTokens: 2048 },
  'interview.closing': { thinking: 'disabled', maxTokens: 2048 },
  'review.supplement': reviewParams,
  'review.generate': reviewParams,
  'review.verify': reviewParams,
  'review.direct_baseline': reviewParams,
  'lesson.select_sources': { thinking: 'enabled', reasoningEffort: 'low', maxTokens: 4096 },
  'lesson.plan': { thinking: 'enabled', reasoningEffort: 'low', maxTokens: 8192 },
  'lesson.extra_practice': { thinking: 'enabled', reasoningEffort: 'high', maxTokens: 8192 },
  'lesson.check_choice': { thinking: 'enabled', reasoningEffort: 'high', maxTokens: 8192 },
  'lesson.solve_choice': { thinking: 'enabled', reasoningEffort: 'high', maxTokens: 8192 },
  'lesson.transfer': { thinking: 'enabled', reasoningEffort: 'high', maxTokens: 8192 },
  'lesson.generate': { thinking: 'enabled', reasoningEffort: 'low', maxTokens: 24576 },
  'lesson.opening': { thinking: 'enabled', reasoningEffort: 'low', maxTokens: 8192 },
  'lesson.audit_opening': { thinking: 'enabled', reasoningEffort: 'high', maxTokens: 12288 },
  'lesson.audit': { thinking: 'enabled', reasoningEffort: 'high', maxTokens: 49152 },
  'lesson.listen': { thinking: 'enabled', reasoningEffort: 'low', maxTokens: 6144 },
  'lesson.challenge': { thinking: 'enabled', reasoningEffort: 'high', maxTokens: 24576 },
  'lesson.patch': { thinking: 'enabled', reasoningEffort: 'low', maxTokens: 4096 },
  'lesson.revise': { thinking: 'enabled', reasoningEffort: 'low', maxTokens: 24576 },
  'lesson.widget': { thinking: 'enabled', reasoningEffort: 'low', maxTokens: 32768 },
  'lesson.compose': { thinking: 'enabled', reasoningEffort: 'low', maxTokens: 6144 },
  'lesson.sanity': { thinking: 'enabled', reasoningEffort: 'low', maxTokens: 2048 },
  'lesson.speak_back_check': { thinking: 'disabled', maxTokens: 1024 },
  'tutor.ground': { thinking: 'enabled', reasoningEffort: 'high', maxTokens: 8192 },
  'tutor.chat': { thinking: 'disabled', maxTokens: 8192 },
  'tutor.practice': { thinking: 'enabled', reasoningEffort: 'low', maxTokens: 2048 },
  'smoke.json': { thinking: 'enabled', reasoningEffort: 'low', maxTokens: 512 },
} as const satisfies Record<string, PurposeConfig>;
export type LlmPurpose = keyof typeof generationConfig;

export type EnabledPurpose = {
  [K in LlmPurpose]: (typeof generationConfig)[K]['thinking'] extends 'enabled' ? K : never;
}[LlmPurpose];

export type DisabledPurpose = {
  [K in LlmPurpose]: (typeof generationConfig)[K]['thinking'] extends 'disabled' ? K : never;
}[LlmPurpose];

export type EnabledGenerationParams = {
  thinking: 'enabled';
  reasoningEffort: ReasoningEffort;
  maxTokens: number;
  responseFormat: ResponseFormat;
};

export type DisabledGenerationParams = {
  thinking: 'disabled';
  reasoningEffort?: undefined;
  maxTokens: number;
  responseFormat: ResponseFormat;
};

export type GenerationParams = EnabledGenerationParams | DisabledGenerationParams;

export function generationParams(
  purpose: DisabledPurpose,
  format: ResponseFormat,
  promptId?: string,
): DisabledGenerationParams;
export function generationParams(
  purpose: EnabledPurpose,
  format: ResponseFormat,
  promptId?: string,
): EnabledGenerationParams;
export function generationParams(
  purpose: LlmPurpose,
  format: ResponseFormat,
  promptId?: string,
): GenerationParams;
export function generationParams(
  purpose: LlmPurpose,
  format: ResponseFormat,
  promptId?: string,
): GenerationParams {
  const entry = generationConfig[purpose];
  if (entry.thinking === 'disabled') {
    return {
      thinking: 'disabled',
      maxTokens: entry.maxTokens,
      responseFormat: format,
    };
  }
  if (
    purpose === 'review.verify' &&
    (promptId === 'review.material_boundary' || promptId === 'review.requirements')
  ) {
    return {
      thinking: 'enabled',
      reasoningEffort: 'low',
      maxTokens: Math.min(
        entry.maxTokens,
        promptId === 'review.requirements' ? 8192 : getEnv().DEEPSEEK_MATERIAL_MAX_TOKENS,
      ),
      responseFormat: format,
    };
  }
  if (
    (purpose === 'review.generate' &&
      (promptId === 'review.generate.product' || promptId === 'review.discover')) ||
    (purpose === 'review.verify' &&
      (promptId === 'review.verify.product' || promptId === 'review.locate_material'))
  ) {
    return {
      thinking: 'enabled',
      reasoningEffort: 'low',
      maxTokens: Math.min(entry.maxTokens, 4096),
      responseFormat: format,
    };
  }
  return {
    thinking: 'enabled',
    reasoningEffort: entry.reasoningEffort,
    maxTokens: entry.maxTokens,
    responseFormat: format,
  };
}
