import { archetypeProfile, classifyRoleArchetype } from '../../lib/role-archetype';
import { materialForTurn, materialOpportunity } from '../domain/interview-material';
import type { MaterialHint } from '../../lib/personal-materials';
import { askMainQuestion, decideFollowUp } from '../agents/interviewer';
import { ModelCallError } from '../ai/types';
import { mainQuestionSchema, type InterviewMaterials } from '../agents/interviewer/schema';
import type { generateStructured } from '../ai';
import type { CallContext } from '../ai/call-record';
import type { RoleConfig } from '../content/role-config';
import {
  advanceInterview,
  effectiveInterviewPressure,
  grillingStageForState,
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
  const selected = criteria.find((c) => c.criterionId === topic.practice?.criterionId);
  if (selected) return [selected];
  const rotation = topic.practice?.criterionRotation ?? 0;
  return [criteria[rotation % criteria.length]!];
}

// Retain one preferred target for rotation. A technical detail or a change of
// interview angle may make a different criterion of the very same task applicable.
export function alternateQuestionCriteria(role: RoleConfig, state: InterviewState) {
  if (!state.session || state.session.round === 'hr') return [];
  const primary = interviewMainCriteria(role, state);
  return interviewTopicCriteria(role, state.plan[state.mainIndex]!).filter(
    (criterion) => !primary.includes(criterion),
  );
}

function truncateText(text: string, limit: number): string {
  const chars = Array.from(text.trim());
  return chars.length <= limit ? chars.join('') : chars.slice(0, limit - 1).join('') + '…';
}

function summarizePriorTurns(
  history: InterviewMaterials['history'],
  currentMainIndex: number,
): NonNullable<InterviewMaterials['priorTurnsSummary']> {
  const grouped = new Map<number, InterviewMaterials['history']>();
  for (const turn of history) {
    if (turn.mainIndex >= currentMainIndex) continue;
    const bucket = grouped.get(turn.mainIndex);
    if (bucket) bucket.push(turn);
    else grouped.set(turn.mainIndex, [turn]);
  }
  const summaries: NonNullable<InterviewMaterials['priorTurnsSummary']> = [];
  for (const [mainIndex, turns] of grouped) {
    const mainTurn = turns.find((t) => t.followUpIndex === 0) ?? turns[0]!;
    const answers = turns
      .map((t) => t.answer?.trim())
      .filter((value): value is string => Boolean(value));
    summaries.push({
      mainIndex,
      question: truncateText(mainTurn.question, 120),
      answerSummary: answers.length ? truncateText(answers.join(' / '), 180) : '（未作答或跳过）',
    });
  }
  return summaries;
}

function stepMaterials(
  state: InterviewState,
  role: RoleConfig,
  documents: InterviewMaterials['documents'],
  hints?: MaterialHint[],
): InterviewMaterials {
  const topic = state.plan[state.mainIndex]!;
  const hr = state.session?.round === 'hr';
  const targeted = hr || !!(topic.practice?.routeExercise || topic.practice?.personalSkillId);
  const criteria = interviewMainCriteria(role, state);
  const alternatives = state.status === 'asking' ? alternateQuestionCriteria(role, state) : [];
  const singleJudgment = Boolean(state.session);
  const previousDecision = state.turns.at(-1)?.decision?.proposal;
  const profile = archetypeProfile(
    classifyRoleArchetype({ roleId: role.roleId, title: role.name }),
  );
  const archetype = {
    archetype: profile.archetype,
    label: profile.label,
    pressureFocusHints: profile.pressureFocusHints,
  };
  const pressure = effectiveInterviewPressure(state);
  const grillingStage = grillingStageForState(state);
  return {
    roleName: role.name,
    pressure,
    archetype,
    ...(grillingStage && { grillingStage }),
    ...(topic.practice?.format && {
      depth: { format: topic.practice.format, allowHandoff: topic.practice.allowHandoff },
    }),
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
          newScenario: topic.practice.newScenario,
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
    ...(alternatives.length > 0 && {
      otherCriteria: alternatives.map(({ criterionId, description }) => ({
        criterionId,
        description,
      })),
    }),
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
  mode: 'interactive' | 'preview' = 'interactive',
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
  if (state.status === 'asking' && state.materialInterview && topic.materialQuestion)
    return advanceInterview(state, {
      type: 'present_material',
      targetCriterionIds: interviewTopicCriteria(role, topic).map((c) => c.criterionId),
    });
  const materials = stepMaterials(state, role, documents, hints);
  if (state.status === 'asking') {
    let result;
    try {
      result = await askMainQuestion(materials, ctx, signal, generate);
    } catch (error) {
      if (
        mode === 'preview' ||
        !materials.session ||
        state.retake ||
        signal?.aborted ||
        !malformed(error)
      )
        throw error;
      const draft = recoveryQuestion(materials, topic.practice?.taskBrief);
      if (!draft) throw error;
      return advanceInterview(state, { type: 'recover_main', draft, reason: error.code });
    }
    return advanceInterview(state, {
      type: 'present_main',
      draft: result.output,
      call: callRef(result),
      materialCheck: result.materialCheck,
    });
  }
  // Keep private routeExercise/recentQuestions out of follow-up context while preserving
  // real resume/JD documents, active criteria, rules, pressure, grilling stage, archetype,
  // compact earlier-turn summaries, and the full current exchange.
  const exchange = materials.history.filter((t) => t.mainIndex === state.mainIndex);
  const priorTurnsSummary = summarizePriorTurns(materials.history, state.mainIndex);
  const visible: InterviewMaterials = state.session
    ? {
        roleName: materials.roleName,
        pressure: materials.pressure,
        archetype: materials.archetype,
        ...(materials.grillingStage && { grillingStage: materials.grillingStage }),
        ...(materials.depth && {
          depth: { ...materials.depth, branches: topic.practice?.publicCard?.branches },
        }),
        session: materials.session,
        focus: exchange[0]!.question,
        round: materials.round,
        history: exchange,
        ...(priorTurnsSummary.length > 0 && { priorTurnsSummary }),
        visibleMaterial: materialForTurn(state, state.turns.at(-1)),
        criteria: materials.criteria,
        templates: [],
        rules: materials.rules,
        documents: materials.documents,
      }
    : materials;
  let result;
  try {
    result = await decideFollowUp(
      visible,
      ctx,
      signal,
      generate,
      state.turns.at(-1)?.materialCheck,
    );
  } catch (error) {
    if (
      mode === 'preview' ||
      !materials.session ||
      state.retake ||
      signal?.aborted ||
      !malformed(error)
    )
      throw error;
    return advanceInterview(state, { type: 'skip_invalid_probe' });
  }
  return advanceInterview(state, {
    type: 'decision',
    proposal: result.output,
    call: callRef(result),
  });
}

/** A timeout may use an independently authored question or a complete visible task. */
export function recoverTimedOutMain(
  state: InterviewState,
  role: RoleConfig,
  documents: InterviewMaterials['documents'],
) {
  if (
    state.status !== 'asking' ||
    state.followUpIndex ||
    !state.session ||
    state.guidedPractice ||
    state.retake ||
    state.materialInterview
  )
    return;
  const topic = state.plan[state.mainIndex];
  const practice = topic?.practice;
  if (
    !practice ||
    practice.personalSkillId ||
    practice.newScenario ||
    !['professional', 'combined'].includes(state.session.round) ||
    !topic.angle ||
    !['practice', 'scenario', 'diagnosis', 'tradeoff'].includes(topic.angle)
  )
    return;
  const materials = stepMaterials(state, role, documents);
  if (materials.continuationQuote) return;
  let draft;
  if (practice.format === 'task') {
    draft = recoveryQuestion(materials, practice.taskBrief);
  } else if (practice.format === 'foundation' || practice.format === 'scenario') {
    for (const question of [practice.publicCard?.[practice.format], practice.routeExercise]) {
      // A saved exercise must be a standalone interview question. It may not assume
      // experience or refer to evidence that the candidate has not seen.
      if (
        !question ||
        !/[？?]$/u.test(question) ||
        /你(?:的|在|.{0,4}(?:提到|负责|做过|说过))|结合(?:你的|以往)|上一题|刚才/u.test(question)
      )
        continue;
      const checked = mainQuestionSchema(materials, true).safeParse({
        question,
        basis: null,
        questionTemplateId: null,
        targetCriterionIds: [],
      });
      if (checked.success) {
        draft = checked.data;
        break;
      }
    }
  }
  if (draft)
    return advanceInterview(state, { type: 'recover_main', draft, reason: 'wait_timeout' });
}

function malformed(error: unknown): error is ModelCallError & {
  code: 'invalid_schema' | 'invalid_json' | 'empty_content' | 'truncated';
} {
  return (
    error instanceof ModelCallError &&
    ['invalid_schema', 'invalid_json', 'empty_content', 'truncated'].includes(error.code)
  );
}

// Only a learner-facing task can be reused verbatim. Never interpolate a
// criterion or anything returned by a failed model call.
function recoveryQuestion(materials: InterviewMaterials, taskBrief?: string) {
  if (materials.depth?.format === 'task') {
    if (!taskBrief || materials.practice?.newScenario || !materials.materialOpportunity) return;
    const checked = mainQuestionSchema(materials, true).safeParse({
      question: '看这份材料，请给出你的解答。',
      material: taskBrief,
      basis: null,
      questionTemplateId: null,
      targetCriterionIds: [],
    });
    return checked.success ? checked.data : undefined;
  }
  const subject = materials.focus.trim();
  if (!/^[\p{L}\p{N}\p{Zs}（）()、·+.#/，,：:—&%\-]{1,100}$/u.test(subject)) return;
  const questions =
    materials.depth?.format === 'foundation'
      ? ['「' + subject + '」的核心原理是什么？', '「' + subject + '」在什么条件下适用？']
      : materials.depth?.format === 'experience'
        ? ['能选一段和「' + subject + '」相关的经历讲讲自己做的部分吗？']
        : materials.session?.round === 'hr'
          ? [
              '谈到「' + subject + '」，你对下一份工作有什么期待？',
              '在「' + subject + '」这方面，你希望自己有怎样的成长？',
            ]
          : [
              '如果让你接手「' + subject + '」这项工作，你会先确认什么？',
              '做「' + subject + '」时，你怎么判断结果能不能交付？',
              '关于「' + subject + '」，什么情况会让你改变原来的做法？',
            ];
  const schema = mainQuestionSchema(materials, true);
  for (const question of questions) {
    const checked = schema.safeParse({
      question,
      basis: null,
      questionTemplateId: null,
      targetCriterionIds: [],
    });
    if (checked.success) return checked.data;
  }
}
