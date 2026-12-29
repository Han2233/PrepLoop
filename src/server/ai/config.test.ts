import { describe, expect, it } from 'vitest';
import { generationConfig, generationParams, type LlmPurpose } from './config';

const disabledPurposes = [
  'account.verify_key',
  'interview.question',
  'interview.follow_up',
  'interview.closing',
  'tutor.chat',
  'lesson.compose',
  'lesson.sanity',
  'lesson.speak_back_check',
  'planner.role_scope',
  'planner.outline',
] as const satisfies readonly LlmPurpose[];

const enabledRepresentativePurposes = [
  'review.generate',
  'review.verify',
  'review.direct_baseline',
  'review.supplement',
  'lesson.plan',
  'lesson.generate',
  'lesson.audit',
  'lesson.revise',
  'lesson.widget',
  'planner.match',
  'planner.prepare',
  'planner.expand_section',
  'smoke.json',
] as const satisfies readonly LlmPurpose[];

describe('generationParams selective thinking', () => {
  it('disables thinking and omits reasoningEffort for fast interactive purposes', () => {
    for (const purpose of disabledPurposes) {
      const format =
        purpose === 'account.verify_key' || purpose === 'tutor.chat' ? 'text' : 'json_object';
      const params = generationParams(purpose, format);
      expect(params.thinking).toBe('disabled');
      expect('reasoningEffort' in params).toBe(false);
      expect(params.responseFormat).toBe(format);
      expect(params.maxTokens).toBe(generationConfig[purpose].maxTokens);
    }
    const sessionQuestion = generationParams(
      'interview.question',
      'json_object',
      'interview.question.session',
    );
    expect(sessionQuestion).toEqual({
      thinking: 'disabled',
      maxTokens: 4096,
      responseFormat: 'json_object',
    });
    expect('reasoningEffort' in sessionQuestion).toBe(false);
  });

  it('keeps thinking enabled with reasoningEffort for analytical, review, and lesson purposes', () => {
    for (const purpose of enabledRepresentativePurposes) {
      const params = generationParams(purpose, 'json_object');
      expect(params.thinking).toBe('enabled');
      expect(params.reasoningEffort).toMatch(/^(low|high)$/);
      expect(params.responseFormat).toBe('json_object');
    }
    const disabledSet = new Set<string>(disabledPurposes);
    for (const purpose of Object.keys(generationConfig) as LlmPurpose[]) {
      const params = generationParams(purpose, 'json_object');
      if (disabledSet.has(purpose)) {
        expect(params.thinking).toBe('disabled');
        expect('reasoningEffort' in params).toBe(false);
      } else {
        expect(params.thinking).toBe('enabled');
        if (params.thinking === 'enabled') expect(params.reasoningEffort).toBeDefined();
      }
    }
  });

  it('preserves review.verify material boundary and requirements overrides', () => {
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
    expect(
      generationParams('review.generate', 'json_object', 'review.generate.product'),
    ).toMatchObject({
      thinking: 'disabled',
      maxTokens: 6144,
      responseFormat: 'json_object',
    });
    expect(generationParams('review.verify', 'json_object', 'review.verify.product')).toMatchObject(
      {
        thinking: 'disabled',
        maxTokens: 6144,
        responseFormat: 'json_object',
      },
    );
  });
});
