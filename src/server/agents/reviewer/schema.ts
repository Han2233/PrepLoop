import { z } from 'zod';
import { issueTypeSchema } from '../../../lib/review-status';

const text = z.string().trim().min(1);
const quote = z.string().refine((s) => s.trim().length > 0, 'Quote must contain text.');

export const proposalSchema = z.strictObject({
  skillId: text,
  criterionId: text,
  issueType: issueTypeSchema.nullable(),
  claim: text,
  questionQuote: quote.optional(),
  mistakenQuote: quote.optional(),
  demonstration: z.strictObject({ premise: text, steps: text, result: text }).optional(),
  evidence: z.array(z.strictObject({ utteranceId: text, quote })),
  passageIds: z.array(text),
  suggestion: text.nullable(),
});
export type ReviewProposal = z.infer<typeof proposalSchema>;
export const draftSchema = z.strictObject({ findings: z.array(proposalSchema) });

export const comparisonFindingSchema = proposalSchema
  .pick({ issueType: true, claim: true, suggestion: true })
  .refine((f) => (f.issueType === null) === (f.suggestion === null), {
    message: 'Give one action for a problem and no action for a demonstrated point.',
  });
export type ComparisonFinding = z.infer<typeof comparisonFindingSchema>;
export const directFeedbackSchema = z.strictObject({ findings: z.array(comparisonFindingSchema) });

const decimal = z
  .union([z.number(), z.string()])
  .transform(String)
  .pipe(z.string().regex(/^-?\d{1,15}(?:\.\d{1,10})?$/));
const quantityCheck = z.union([
  z.strictObject({
    left: decimal,
    operator: z.enum(['+', '-', '*', '/']),
    right: decimal,
    stated: decimal,
  }),
  z.strictObject({ notApplicable: text }),
]);
export type QuantityCheck = z.infer<typeof quantityCheck>;

export const materialEvidenceCheck = z.discriminatedUnion('relation', [
  z.strictObject({ relation: z.literal('supported'), materialQuote: quote }),
  z.strictObject({ relation: z.literal('candidate_only') }),
  z.strictObject({ relation: z.literal('undetermined') }),
]);
export const materialCitations = z.strictObject({
  citations: z.array(
    z.strictObject({
      draftId: z.int().positive(),
      materialQuote: quote.nullable(),
    }),
  ),
});
export const materialBoundarySchema = z.strictObject({
  observable: z.array(z.strictObject({ quote, meaning: text.max(250) })).max(6),
  unknown: text.max(500).nullable(),
});
export type MaterialBoundary = z.infer<typeof materialBoundarySchema>;
const decision = z.strictObject({ draftId: z.int().positive(), reason: text });
export const verificationSchema = z.strictObject({
  decisions: z.array(
    z.discriminatedUnion('verdict', [
      decision.extend({
        verdict: z.literal('keep'),
        quantityCheck: quantityCheck.optional(),
        replay: text.optional(),
      }),
      decision.extend({ verdict: z.enum(['withdraw', 'insufficient_evidence']) }),
      decision.extend({
        verdict: z.literal('revise'),
        replacement: proposalSchema,
        quantityCheck: quantityCheck.optional(),
        replay: text.optional(),
      }),
    ]),
  ),
});

export const evidenceVerificationSchema = verificationSchema.extend({
  decisions: z.array(
    z.discriminatedUnion('verdict', [
      verificationSchema.shape.decisions.element.options[0].extend({
        evidenceCheck: materialEvidenceCheck,
      }),
      verificationSchema.shape.decisions.element.options[1],
      verificationSchema.shape.decisions.element.options[2].extend({
        evidenceCheck: materialEvidenceCheck,
      }),
    ]),
  ),
});

const selectedTarget = z.strictObject({ criterionId: text, questionQuote: quote }).nullable();
export const scopedVerificationSchema = verificationSchema.extend({ selectedTarget });
export const scopedEvidenceVerificationSchema = evidenceVerificationSchema.extend({
  selectedTarget,
});

export interface ReviewerMaterials {
  reviewScopeMode?: 'match_question' | 'open';
  roleName: string;
  followUpIndex: number;
  documents: { resume: string | null; jobDescription: string | null };
  questionUtteranceIds: string[];
  answerUtteranceIds: string[];
  dialogue: {
    utteranceId: string;
    speakerRole: 'candidate' | 'interviewer' | 'unknown';
    text: string;
  }[];
  criteria: { criterionId: string; skillId: string; description: string }[];
  passages: { passageId: string; text: string; title: string; sourceTitle: string }[];
}

export interface DraftForVerification {
  draftId: number;
  proposal: ReviewProposal;
  validationErrors: string[];
}
