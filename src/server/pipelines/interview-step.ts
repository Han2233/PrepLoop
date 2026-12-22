import { materialForTurn, materialOpportunity } from '../domain/interview-material';
import type { MaterialHint } from '../../lib/personal-materials';
import { askMainQuestion, decideFollowUp } from '../agents/interviewer';
import type { InterviewMaterials } from '../agents/interviewer/schema';
import type { generateStructured } from '../ai';
import type { CallContext } from '../ai/call-record';
import type { RoleConfig } from '../content/role-config';
import {
  advanceInterview,
  shouldSkipProbe,
  type InterviewCall,
  type InterviewState,
  type InterviewTopic,
} from '../domain/interview-state';

function callRef({ invocationId, attempt, promptRef }: InterviewCall): InterviewCall {
  return { invocationId, attempt, promptRef };
}

/** Use the criteria authored for the route task, even when it references a catalog skill. */
export function interviewTopicCriteria(role: RoleConfig, topic: InterviewTopic) {
  return role.criteria.filter(
    (criterion) =>
      !criterion.deprecated &&
      topic.skillIds.includes(criterion.skillId) &&
      (!topic.practice?.routeExercise ||
        (/^\.(practice-)?check[1-9]\d*$/.test(
          criterion.criterionId.slice(criterion.skillId.length),
        ) &&
          criterion.criterionId.startsWith(criterion.skillId))),
  );
}

export function interviewMainCriteria(role: RoleConfig, state: InterviewState) {
  if (state.session?.round === 'hr') return [];
  const topic = state.plan[state.mainIndex]!;
  const criteria = interviewTopicCriteria(role, topic);
  if (!state.session || criteria.length < 2) return criteria;
  const rotation = topic.practice?.criterionRotation ?? 0;
  return [criteria[rotation % criteria.length]!];
}

/** One checkpoint per step: a failed main-question call never repeats an accepted decision. */
export async function runInterviewStep(
  state: InterviewState,
  role: RoleConfig,
  documents: InterviewMaterials['documents'],
  ctx: CallContext,
  signal?: AbortSignal,
  generate?: typeof generateStructured,
  hints?: MaterialHint[],
) {
  signal?.throwIfAborted();
  if (state.status !== 'asking' && state.status !== 'deciding')
    throw new Error('No interviewer step pending.');
  if (
    state.roleId !== role.roleId ||
    state.roleVersion !== role.version ||
    state.questionsVersion !== role.questionsVersion ||
    state.rubricVersion !== role.rubricVersion
  )
    throw new Error('Interview requires its original role configuration.');
  if (state.status === 'asking' && state.followUpIndex > 0)
    return advanceInterview(state, { type: 'present_follow_up' });
  // Once the limit is reached a provider outage cannot delay switching or finishing.
  if (state.status === 'deciding' && shouldSkipProbe(state))
    return advanceInterview(state, { type: 'apply_limit' });
  const topic = state.plan[state.mainIndex]!;
  const hr = state.session?.round === 'hr';
  const targeted = hr || !!(topic.practice?.routeExercise || topic.practice?.personalSkillId);
  const criteria = interviewMainCriteria(role, state);
  const singleJudgment = Boolean(state.session);
  const previousDecision = state.turns.at(-1)?.decision?.proposal;
  const materials: InterviewMaterials = {
    roleName: role.name,
    ...(state.session &&
      topic.angle && { session: { round: state.session.round, angle: topic.angle } }),
    focus: topic.focus,
    ...(singleJudgment &&
      state.status === 'asking' &&
      previousDecision?.decision === 'next_question' &&
      previousDecision.continuationQuote && {
        continuationQuote: previousDecision.continuationQuote,
      }),
    ...(state.status === 'asking' && materialOpportunity(state) && { materialOpportunity: true }),
    ...(topic.practice &&
      (state.status === 'asking' || targeted) && {
        practice: {
          approach: topic.practice.approach,
          routeExercise: topic.practice.routeExercise,
          recentQuestions: topic.practice.recentQuestions,
          selectedPersonalTopic: !!topic.practice.personalSkillId,
        },
      }),
    round: { number: state.mainIndex + 1, total: state.plan.length },
    documents,
    history: state.turns.map(({ mainIndex, followUpIndex, question, answer }) => ({
      mainIndex,
      followUpIndex,
      question,
      answer,
    })),
    criteria: criteria.map(({ criterionId, description }) => ({ criterionId, description })),
    // A route exercise has a narrower scope than the matched catalog skill.
    templates:
      targeted || singleJudgment
        ? []
        : role.questionTemplates
            .filter((t) => !t.deprecated && t.skillIds.some((id) => topic.skillIds.includes(id)))
            .slice(0, 3)
            .map(({ questionTemplateId, prompt }) => ({ questionTemplateId, prompt })),
    rules: hr
      ? []
      : targeted
        ? [
            {
              when: '回答缺少关键依据或适用条件',
              ask: '围绕本题练习目标和刚才的回答，请候选人解释一个会改变判断的条件。',
            },
          ]
        : role.followUpPolicy.rules,
    ...(!hr &&
      hints?.length &&
      state.status === 'asking' && { personalAngles: hints.map((h) => h.focus) }),
  };
  if (state.status === 'asking') {
    const result = await askMainQuestion(materials, ctx, signal, generate);
    return advanceInterview(state, {
      type: 'present_main',
      draft: result.output,
      call: callRef(result),
    });
  }
  // A short spoken question may omit facts and tasks from the private exercise.
  // The listener can only be asked to clarify what has actually been said.
  const exchange = materials.history.filter((t) => t.mainIndex === state.mainIndex);
  const visible: InterviewMaterials = state.session
    ? {
        roleName: materials.roleName,
        session: materials.session,
        focus: exchange[0]!.question,
        round: materials.round,
        history: exchange,
        visibleMaterial: materialForTurn(state, state.turns.at(-1)),
        criteria: [],
        templates: [],
        rules: [],
        documents: { resume: '', job_description: '' },
      }
    : materials;
  const result = await decideFollowUp(visible, ctx, signal, generate);
  return advanceInterview(state, {
    type: 'decision',
    proposal: result.output,
    call: callRef(result),
  });
}
