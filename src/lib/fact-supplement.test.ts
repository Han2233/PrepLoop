import { expect, it } from 'vitest';
import { requestedSupplement, supplementText } from './fact-supplement';
it('routes unresolved verification to clarification without treating withdrawn feedback as a task', () => {
  expect(requestedSupplement({ verdict: 'insufficient_evidence', action: null })).toBe(
    'clarification',
  );
  expect(
    requestedSupplement({ verdict: 'withdraw', action: { type: 'clarify', instruction: '核对' } }),
  ).toBeNull();
  expect(requestedSupplement({ verdict: 'keep', action: null })).toBeNull();
  expect(supplementText.safeParse('x'.repeat(2001)).success).toBe(false);
  expect(supplementText.safeParse('x\0').success).toBe(false);
});
