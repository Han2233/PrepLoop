import { expect, it } from 'vitest';
import { issueTypeSchema } from '../../lib/review-status';
import { reviewAction } from './review-action';

it.each(['keep', 'revise'] as const)('routes accepted issues for %s', (verdict) => {
  expect(issueTypeSchema.options.map((issue) => reviewAction(verdict, issue))).toEqual([
    'learn',
    're_answer',
    'supply_facts',
    'clarify',
  ]);
  expect(reviewAction(verdict, null)).toBeNull();
});
it.each(['withdraw', 'insufficient_evidence'] as const)('produces no action for %s', (verdict) => {
  for (const issue of issueTypeSchema.options) expect(reviewAction(verdict, issue)).toBeNull();
});
