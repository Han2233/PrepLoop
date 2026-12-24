import { expect, it } from 'vitest';
import {
  evidenceReviewDraftPrompt,
  evidenceReviewVerifyPrompt,
  reviewDraftPrompt,
  reviewVerifyPrompt,
} from './prompts';

it('separates result evidence from method attribution in both product stages only', () => {
  for (const prompt of [evidenceReviewDraftPrompt, evidenceReviewVerifyPrompt]) {
    expect(prompt.template).toContain('结果正确不证明候选人讲过推导过程');
    expect(prompt.template).toContain('题目只问结果时，未展开过程不扣分');
  }
  expect(evidenceReviewVerifyPrompt.template).toContain('删去无依据的过程归因');
  for (const prompt of [reviewDraftPrompt, reviewVerifyPrompt]) {
    expect(prompt.template).not.toContain('结果正确不证明候选人讲过推导过程');
  }
});
