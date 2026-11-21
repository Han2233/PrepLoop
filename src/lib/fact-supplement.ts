import { z } from 'zod';
import type { ReportFinding } from './review-detail';

export const supplementText = z
  .string()
  .trim()
  .min(1)
  .max(2000)
  .refine((text) => !text.includes('\0'));
export const supplementKind = z.enum(['experience', 'clarification']);
export type SupplementKind = z.infer<typeof supplementKind>;
export const supplementLabels = { experience: '补充经历', clarification: '澄清上下文' } as const;

export function requestedSupplement(
  finding: Pick<ReportFinding, 'verdict' | 'action'>,
): SupplementKind | null {
  if (finding.verdict === 'insufficient_evidence') return 'clarification';
  if (finding.verdict !== 'keep' && finding.verdict !== 'revise') return null;
  if (finding.action?.type === 'clarify') return 'clarification';
  return finding.action?.type === 'supply_facts' ? 'experience' : null;
}

export const supplementSource = z.strictObject({
  id: z.uuid(),
  reviewId: z.uuid(),
  findingId: z.uuid(),
  kind: supplementKind,
  text: supplementText,
});
export type SupplementSource = z.infer<typeof supplementSource>;
