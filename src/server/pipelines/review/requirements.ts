import type {
  MappedBoundary,
  Requirement,
  ReviewProposal,
  RepairCheck,
} from '../../agents/reviewer/schema';
import type { ReviewContext } from './context';

export function usesRequirements(mode: ReviewContext['materials']['reviewScopeMode']) {
  return mode === 'match_material' || mode === 'match_spoken';
}

export function matchRequirements(context: ReviewContext, boundary: MappedBoundary) {
  const { qa, utterances, materials } = context;
  const requirements: Requirement[] = [];
  const seen = new Set<string>();
  for (const entry of boundary.requirements) {
    const { source, quote, criterionIndex } = entry;
    const criterion = materials.criteria[criterionIndex - 1];
    if (!criterion || !/[\p{L}\p{N}]/u.test(quote)) continue;
    const matched =
      source === 'question'
        ? qa.questionUtteranceIds.filter((id) => {
            const line = utterances.get(id);
            return line?.speakerRole === 'interviewer' && line.text.includes(quote);
          }).length === 1
        : qa.questionMaterial?.includes(quote);
    const key = JSON.stringify([criterionIndex, source, quote]);
    if (!matched || seen.has(key)) continue;
    seen.add(key);
    requirements.push({
      ...entry,
      criterionId: criterion.criterionId,
      requirementId: requirements.length + 1,
    });
  }
  return requirements;
}

export function needsDiscovery(context: ReviewContext, requirements: Requirement[]) {
  if (!requirements.length) return false;
  const length = context.qa.answerUtteranceIds.reduce(
    (sum, id) => sum + (context.utterances.get(id)?.text.length ?? 0),
    0,
  );
  return requirements.length > 1 || length >= 240;
}

export function requirementFor(requirements: Requirement[] | undefined, proposal: ReviewProposal) {
  if (!requirements || !('requirementId' in proposal)) return undefined;
  return requirements.find(
    (r) => r.requirementId === proposal.requirementId && r.criterionId === proposal.criterionId,
  );
}

// Optional repair-check validator retained for audit metadata and backward compatibility.
// Product mode preserves actionable coaching advice without stripping unverified repairs.
export function approvedRepair(
  checks: RepairCheck[] | undefined,
  draftId: number,
  suggestion: string | null,
) {
  const matching = checks?.filter((c) => c.draftId === draftId);
  if (matching?.length !== 1) return;
  const check = matching[0]!;
  if (check.suggestion !== suggestion || !check.singleRemedy || !check.noExtraAssumptions) return;
  const examples = [check.failure, check.neighbor, check.mirror];
  if (
    new Set(examples.map((c) => c.input)).size !== 3 ||
    new Set(examples.map((c) => c.expected)).size < 2
  )
    return;
  if (
    check.failure.before === check.failure.expected ||
    check.neighbor.before !== check.neighbor.expected
  )
    return;
  if (examples.some((c) => c.after !== c.expected)) return;
  return check;
}

function repairPractice(hasExample: boolean) {
  return (
    (hasExample ? '先手推这条反例，' : '先找一个能复现问题的反例，') +
    '再换一个原本正确的例子和一个条件相反的例子，逐个核对改动后的结果是否符合题意。'
  );
}

// The model can repeat an action outside the suggestion field. Keep descriptive
// clauses only, without altering the candidate quotes or the raw audit record.
export function descriptivePrefix(text: string, suggestion?: string | null) {
  const actions =
    suggestion
      ?.split(/[。！？；;\n]/u)
      .map((s) => s.trim())
      .filter((s) => s.length >= 5) ?? [];
  const directive =
    /建议|改为|改成|改用|替换(?:为|成)|换成|换用|正确做法|解决办法|修复(?:方式|方案)|(?:可以|应该|应当|应|务必|请)(?:先|将|把|改|用|使用|采用|添加|增加|补|输出|返回|选择|设置|保留|去掉|删除|避免|考虑)|\b(?:should|instead|replace|recommend|fix by)\b/iu;
  const safe = [];
  for (const clause of text.split(/(?<=[。！？；;\n])/u)) {
    if (directive.test(clause) || actions.some((action) => clause.includes(action))) break;
    safe.push(clause);
  }
  return safe
    .join('')
    .trim()
    .replace(/[；;]$/u, '。');
}

export function practiceFeedback(
  finding: Pick<ReviewProposal, 'claim' | 'demonstration' | 'suggestion'>,
) {
  const { demonstration, suggestion } = finding;
  const claim =
    descriptivePrefix(finding.claim, suggestion) || '按所引回答中的做法，结果与题目要求不符。';
  return {
    claim,
    suggestion: repairPractice(!!demonstration),
    ...(demonstration && {
      demonstration: {
        premise:
          descriptivePrefix(demonstration.premise, suggestion) || '请以题面明确给出的条件为准。',
        steps:
          descriptivePrefix(demonstration.steps, suggestion) ||
          '按所引回答中的规则逐步推演，核对每一步的结果。',
        result: claim,
      },
    }),
  };
}
