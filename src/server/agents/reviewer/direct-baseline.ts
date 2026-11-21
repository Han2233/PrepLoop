import { generateStructured } from '../../ai';
import type { CallContext } from '../../ai/call-record';
import { generationParams } from '../../ai/config';
import { prepareStructuredPrompt } from '../../ai/prompt';
import type { RoleConfig } from '../../content/role-config';
import { prepareReviewInput, type ReviewInput } from '../../domain/review-input';
import { directBaselinePrompt } from './prompts';
import { directFeedbackSchema } from './schema';

const example = { findings: [] };
export const directBaselinePromptRef = prepareStructuredPrompt(
  directBaselinePrompt,
  directFeedbackSchema,
  example,
).promptRef;

export async function runDirectBaseline(
  input: ReviewInput,
  role: RoleConfig,
  ctx: CallContext,
  signal?: AbortSignal,
  generate = generateStructured,
) {
  signal?.throwIfAborted();
  const { source, materials, hasAnswer } = prepareReviewInput(input, role);
  if (!hasAnswer)
    return { status: 'no_candidate_answer' as const, source, findings: [], calls: [] };
  const purpose = 'review.direct_baseline' as const;
  const { output, ...call } = await generate({
    purpose,
    prompt: directBaselinePrompt,
    schema: directFeedbackSchema,
    example,
    messages: [{ role: 'user', content: JSON.stringify(materials) }],
    ctx,
    signal,
  });
  signal?.throwIfAborted();
  return {
    status: 'reviewed' as const,
    source,
    findings: output.findings,
    calls: [{ purpose, params: generationParams(purpose, 'json_object'), ...call }],
  };
}
