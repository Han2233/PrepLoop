import type { MaterialHint } from '../../lib/personal-materials';
import { askMainQuestion, decideFollowUp } from '../agents/interviewer';
import type { InterviewMaterials } from '../agents/interviewer/schema';
import type { generateStructured } from '../ai';
import type { CallContext } from '../ai/call-record';
import type { RoleConfig } from '../content/role-config';
import {
  advanceInterview,
  type InterviewCall,
  type InterviewState,
} from '../domain/interview-state';

function callRef({ invocationId, attempt, promptRef }: InterviewCall): InterviewCall {
  return { invocationId, attempt, promptRef };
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
  if (state.status === 'deciding' && state.followUpIndex >= state.maxFollowUps)
    return advanceInterview(state, { type: 'apply_limit' });
  const topic = state.plan[state.mainIndex]!;
  const materials: InterviewMaterials = {
    roleName: role.name,
    focus: topic.focus,
    ...(topic.practice &&
      state.status === 'asking' && {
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
    criteria: role.criteria
      .filter((c) => !c.deprecated && topic.skillIds.includes(c.skillId))
      .map(({ criterionId, description }) => ({ criterionId, description })),
    // A one-off route exercise has a narrower scope than the matched catalog skill.
    templates:
      topic.practice?.routeExercise && state.plan.length === 1
        ? []
        : role.questionTemplates
            .filter((t) => !t.deprecated && t.skillIds.some((id) => topic.skillIds.includes(id)))
            .slice(0, 3)
            .map(({ questionTemplateId, prompt }) => ({ questionTemplateId, prompt })),
    rules: role.followUpPolicy.rules,
    ...(hints?.length &&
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
  const result = await decideFollowUp(materials, ctx, signal, generate);
  return advanceInterview(state, {
    type: 'decision',
    proposal: result.output,
    call: callRef(result),
  });
}
