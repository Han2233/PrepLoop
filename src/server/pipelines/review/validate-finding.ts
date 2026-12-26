import type { ReviewProposal, Requirement } from '../../agents/reviewer/schema';
import type { ReviewContext } from './context';
import { usesRequirements } from './requirements';

type SourceUtterance = ReviewContext['qa']['utterances'][number];
function audioRange(u: SourceUtterance) {
  if (
    u.timingPrecision === 'none' ||
    !u.mediaAssetId ||
    u.startMs == null ||
    u.endMs == null ||
    u.endMs <= u.startMs
  )
    return null;
  return {
    mediaAssetId: u.mediaAssetId,
    precision: u.timingPrecision,
    startMs: u.startMs,
    endMs: u.endMs,
  };
}

export function validateFinding(
  context: ReviewContext,
  proposal: ReviewProposal,
  requirement?: Requirement,
  discovery = false,
) {
  const { qa, materials, utterances, retrieval } = context;
  const errors: string[] = [];
  if (discovery && (proposal.issueType !== 'knowledge_gap' || !proposal.demonstration))
    errors.push('missing_counterexample');
  const mapped = usesRequirements(materials.reviewScopeMode);
  if (mapped && (!requirement || requirement.criterionId !== proposal.criterionId))
    errors.push('unmatched_requirement');
  const questionMaterialQuote = requirement?.source === 'material' ? requirement.quote : undefined;
  if (questionMaterialQuote && !qa.questionMaterial?.includes(questionMaterialQuote))
    errors.push('requirement_not_in_material');
  const questionQuote =
    proposal.questionQuote ?? (requirement?.source === 'question' ? requirement.quote : undefined);
  const questionSources = questionQuote
    ? qa.questionUtteranceIds.filter((id) => {
        const source = utterances.get(id);
        return source?.speakerRole === 'interviewer' && source.text.includes(questionQuote);
      })
    : [];
  if (
    (materials.reviewScopeMode === 'match_question' ||
      qa.followUpIndex > 0 ||
      (proposal.demonstration && !questionMaterialQuote) ||
      questionQuote !== undefined) &&
    questionSources.length !== 1
  )
    errors.push('question_quote_not_in_target');
  if (
    materials.reviewScopeMode === 'open' &&
    proposal.issueType !== null &&
    proposal.issueType !== 'unclear_expression'
  )
    errors.push('unscored_question');
  const criterion = materials.criteria.find((c) => c.criterionId === proposal.criterionId);
  if (!criterion) errors.push('criterion_not_in_rubric_scope');
  else if (criterion.skillId !== proposal.skillId) errors.push('criterion_skill_mismatch');
  const evidence = proposal.evidence.flatMap(({ utteranceId, quote }, index) => {
    const u = utterances.get(utteranceId);
    let problem: string;
    if (!u) problem = 'unknown_utterance';
    else if (u.speakerRole !== 'candidate') problem = 'not_candidate';
    else {
      const charStart = u.text.indexOf(quote);
      if (charStart < 0) problem = 'quote_not_found';
      else if (u.text.indexOf(quote, charStart + 1) >= 0) problem = 'ambiguous_quote';
      else
        return [
          {
            revisionId: qa.revisionId,
            utteranceId,
            quote,
            charStart,
            charEnd: charStart + quote.length,
            audio: audioRange(u),
          },
        ];
    }
    errors.push('evidence[' + index + ']:' + problem);
    return [];
  });
  if (!evidence.some((span) => qa.answerUtteranceIds.includes(span.utteranceId)))
    errors.push('missing_target_answer_evidence');
  const { mistakenQuote } = proposal;
  if (proposal.issueType === 'knowledge_gap') {
    const citesStatement =
      mistakenQuote &&
      evidence.some(
        (span) =>
          qa.answerUtteranceIds.includes(span.utteranceId) && span.quote.includes(mistakenQuote),
      );
    if (!citesStatement) errors.push('missing_cited_incorrect_statement');
  }
  const references = proposal.passageIds.flatMap((passageId, index) => {
    const hit = retrieval.hits.find((h) => h.passageId === passageId);
    if (!hit) {
      errors.push('passageIds[' + index + ']:not_retrieved');
      return [];
    }
    return [{ cardId: hit.cardId, cardVersion: hit.cardVersion, passageId }];
  });
  if (proposal.demonstration && proposal.issueType !== 'knowledge_gap')
    errors.push('demonstration_issue_mismatch');
  if (proposal.issueType === 'knowledge_gap' && !references.length && !proposal.demonstration)
    errors.push('missing_knowledge_reference');
  if ((proposal.issueType === null) !== (proposal.suggestion === null))
    errors.push('suggestion_issue_mismatch');
  const finding = errors.length
    ? null
    : {
        qaItemId: qa.qaItemId,
        skillId: proposal.skillId,
        criterionId: proposal.criterionId,
        issueType: proposal.issueType,
        claim: proposal.claim,
        ...(questionMaterialQuote && { questionMaterialQuote }),
        ...(questionQuote ? { questionQuote, questionUtteranceId: questionSources[0]! } : {}),
        ...(proposal.issueType === 'knowledge_gap' && mistakenQuote ? { mistakenQuote } : {}),
        ...(proposal.demonstration ? { demonstration: proposal.demonstration } : {}),
        evidence,
        references,
        suggestion: proposal.suggestion,
      };
  return { finding, validationErrors: errors };
}
