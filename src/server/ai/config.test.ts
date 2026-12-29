import { describe, expect, it } from 'vitest';
import { generationConfig, generationParams, type LlmPurpose } from './config';

const disabledPurposes = ['account.verify_key'] as const satisfies readonly LlmPurpose[];

const uncappedV2Purposes = [
  'planner.role_scope',
  'planner.outline',
  'interview.question',
  'interview.check_material',
  'interview.follow_up',
  'interview.closing',
  'review.product',
  'lesson.compose',
  'lesson.sanity',
  'lesson.speak_back_check',
  'tutor.chat',
] as const satisfies readonly LlmPurpose[];

const cappedEvalPurposes = [
  'review.generate',
  'review.verify',
  'review.direct_baseline',
  'review.supplement',
  'lesson.audit',
  'smoke.json',
] as const satisfies readonly LlmPurpose[];

describe('generationParams uncapped thinking mode', () => {
  it('keeps thinking disabled only for the 1-token API key verification ping', () => {
    for (const purpose of disabledPurposes) {
      const params = generationParams(purpose, 'text');
      expect(params).toEqual({
        thinking: 'disabled',
        maxTokens: 1,
        responseFormat: 'text',
      });
      expect('reasoningEffort' in params).toBe(false);
    }
  });

  it('enables thinking with low effort and omits maxTokens on v2 product purposes', () => {
    for (const purpose of uncappedV2Purposes) {
      const format = purpose === 'tutor.chat' ? 'text' : 'json_object';
      const params = generationParams(purpose, format);
      expect(params).toEqual({
        thinking: 'enabled',
        reasoningEffort: 'low',
        responseFormat: format,
      });
      expect('maxTokens' in params).toBe(false);
    }
  });

  it('preserves explicit maxTokens budgets for eval and legacy review purposes', () => {
    for (const purpose of cappedEvalPurposes) {
      const params = generationParams(purpose, 'json_object');
      expect(params.thinking).toBe('enabled');
      expect('maxTokens' in params && typeof params.maxTokens === 'number').toBe(true);
    }
    const disabledSet = new Set<string>(disabledPurposes);
    for (const purpose of Object.keys(generationConfig) as LlmPurpose[]) {
      const params = generationParams(purpose, 'json_object');
      if (disabledSet.has(purpose)) {
        expect(params.thinking).toBe('disabled');
      } else {
        expect(params.thinking).toBe('enabled');
      }
    }
  });

  it('preserves review.verify material boundary caps and enables uncapped thinking on product overrides', () => {
    expect(generationParams('review.verify', 'json_object', 'review.requirements')).toMatchObject({
      thinking: 'enabled',
      reasoningEffort: 'low',
      maxTokens: 8192,
      responseFormat: 'json_object',
    });
    expect(
      generationParams('review.verify', 'json_object', 'review.material_boundary'),
    ).toMatchObject({
      thinking: 'enabled',
      reasoningEffort: 'low',
      maxTokens: 2048,
      responseFormat: 'json_object',
    });
    const productGen = generationParams(
      'review.generate',
      'json_object',
      'review.generate.product',
    );
    expect(productGen).toEqual({
      thinking: 'enabled',
      reasoningEffort: 'low',
      responseFormat: 'json_object',
    });
    expect('maxTokens' in productGen).toBe(false);
    const productVerify = generationParams('review.verify', 'json_object', 'review.verify.product');
    expect(productVerify).toEqual({
      thinking: 'enabled',
      reasoningEffort: 'low',
      responseFormat: 'json_object',
    });
    expect('maxTokens' in productVerify).toBe(false);
  });
});
