import type { ReviewProposal } from '../../agents/reviewer/schema';
import type { ReviewContext } from './context';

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

export function validateFinding(context: ReviewContext, proposal: ReviewProposal) {
  const { qa, materials, utterances, retrieval } = context;
  const errors: string[] = [];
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
  const references = proposal.passageIds.flatMap((passageId, index) => {
    const hit = retrieval.hits.find((h) => h.passageId === passageId);
    if (!hit) {
      errors.push('passageIds[' + index + ']:not_retrieved');
      return [];
    }
    return [{ cardId: hit.cardId, cardVersion: hit.cardVersion, passageId }];
  });
  if (proposal.issueType === 'knowledge_gap' && !references.length)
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
        evidence,
        references,
        suggestion: proposal.suggestion,
      };
  return { finding, validationErrors: errors };
}
