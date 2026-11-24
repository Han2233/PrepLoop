import { z } from 'zod';
import { lessonSchema } from '../../../lib/lesson';
import { auditLesson, generateLesson, type LessonMaterials } from '../../agents/tutor';
import {
  checkTransfer,
  checkChoice,
  choiceCheckSchema,
  choiceSolutionSchema,
  solveChoice,
  judgmentPlanSchema,
  planJudgment,
  transferSchema,
} from '../../agents/tutor/judgment';
import { draftSchema, lessonAuditSchema } from '../../agents/tutor/schema';
import type { generateStructured } from '../../ai';
import type { CallContext } from '../../ai/call-record';
import type { KnowledgeCard } from '../../content/knowledge-card';
import type { RoleConfig } from '../../content/role-config';
import { selectLessonSources, selectedPassagesSchema } from '../../agents/tutor/select-sources';
import {
  publicLessonSourcesSchema,
  type PublicLessonSources,
} from '../../retrieval/retrieval-snapshot';
import { searchKnowledgeCards, tokenize } from '../../retrieval/search-knowledge-cards';
import { locateReviewNotes, publishableDraftIndex } from '../../domain/lesson-review';

export function prepareLesson(
  role: RoleConfig,
  cards: readonly KnowledgeCard[],
  skillId: string,
  feedback: LessonMaterials['feedback'],
  route?: {
    title: string;
    exercise: string;
    criteria: string[];
    learningGoal: string;
    learnerGoal?: string;
    sequence?: LessonMaterials['sequence'];
    catalogSkill: string | null;
    selectedTopic?: MaterialHint;
  },
) {
  const skill = role.skills
    .flatMap((a) => a.topics)
    .find((t) => t.skillId === skillId && !t.deprecated);
  if (!skill) return null;
  const criteria =
    route?.criteria ??
    role.criteria.filter((c) => c.skillId === skillId && !c.deprecated).map((c) => c.description);
  const query = [
    route?.title ?? skill.title,
    route?.exercise,
    ...criteria,
    feedback?.question,
    feedback?.claim,
  ]
    .filter(Boolean)
    .join('\n');
  // A route can introduce a skill that has no catalogue tag. Search that role's corpus
  // with the locked exercise; the tutor may leave every candidate passage uncited.
  const skillIds = route && !cards.some((card) => card.skills.includes(skillId)) ? [] : [skillId];
  const retrieval = searchKnowledgeCards(role.roleId, cards, { query, skillIds });
  // Role packs cover many topics. Only pass the teaching activity most relevant to this skill.
  const terms = new Set(
    tokenize([skill.title, ...criteria, ...retrieval.hits.map((h) => h.text)].join('\n')),
  );
  // An original route topic has no equivalent bank activity, even if its role has a pack.
  const activities = route?.catalogSkill === null ? [] : role.lessonRequirements;
  const requirements = activities
    .map((text) => ({
      text,
      matches: [...new Set(tokenize(text))].filter((t) => t.length > 1 && terms.has(t)).length,
    }))
    .filter((r) => r.matches > 0)
    .sort((a, b) => b.matches - a.matches)
    .slice(0, 1)
    .map((r) => r.text);
  const materials: LessonMaterials = {
    role: role.name,
    skill: route?.title ?? skill.title,
    ...(route && {
      learningGoal: route.learningGoal,
      ...(route.selectedTopic && { personalGoal: true }),
      ...(route.learnerGoal && { learnerGoal: route.learnerGoal }),
      exercise: route.exercise,
      ...(route.sequence && { sequence: route.sequence }),
      questionReferences: role.questionTemplates
        .filter((q) => !q.deprecated && q.skillIds.includes(skillId))
        .slice(0, 2)
        .map((q) => q.prompt),
    }),
    criteria,
    requirements,
    feedback,
    passages: retrieval.hits.map((h, i) => ({ number: i + 1, title: h.title, text: h.text })),
  };
  return {
    skillId,
    retrieval,
    materials,
    ...(route?.selectedTopic && { selectedTopic: route.selectedTopic }),
  };
}

import { materialHintSchema, type MaterialHint } from '../../../lib/personal-materials';
import { matchMaterialHints } from '../../agents/planner/personal-materials';

// The actual calls retain their full usage and model metadata in llm_calls.
const callSchema = z.object({
  invocationId: z.uuid(),
  attempt: z.int().positive(),
  promptRef: z.string(),
  responseModel: z.string().nullable(),
  requestedModel: z.string(),
});

const planned = z.object({ output: judgmentPlanSchema, call: callSchema });
const selectedHints = z.array(materialHintSchema).max(2).optional();
const selectionSchema = z.object({ passages: selectedPassagesSchema, call: callSchema.nullable() });
export const planCheckpointSchema = z.object({
  plan: planned,
  selectedHints,
  sourceSelection: selectionSchema.optional(),
});
const reviewedQuestion = z.object({ output: transferSchema, call: callSchema });
const authored = z.object({ output: draftSchema, call: callSchema });

const audited = z.object({ output: lessonAuditSchema, call: callSchema });
const revisionPass = z.object({ draft: authored, audit: audited.optional() });
const maxRevisions = 2;

export class LessonQualityError extends Error {}

export const lessonProgressSchema = z.object({
  plan: planned.optional(),
  selectedHints,
  sourceSelection: selectionSchema.optional(),
  transfer: reviewedQuestion.optional(),
  choiceCheck: z.object({ output: choiceCheckSchema, call: callSchema }).optional(),
  solution: z.object({ output: choiceSolutionSchema, call: callSchema }).optional(),
  initial: authored,
  revised: authored.optional(),
  audit: audited.optional(),
  revisions: z.array(revisionPass).max(maxRevisions).optional(),
});
type LessonProgress = z.infer<typeof lessonProgressSchema>;

/** A spent review budget can still publish when one reviewed draft covered every criterion. */
export function hasPublishableReview(progress: LessonProgress) {
  const audits = [progress.audit, ...(progress.revisions ?? []).map((pass) => pass.audit)];
  return publishableDraftIndex(audits.map((audit) => audit?.output)) >= 0;
}

export async function runLesson(
  input: NonNullable<ReturnType<typeof prepareLesson>>,
  ctx: CallContext,
  signal?: AbortSignal,
  generate?: typeof generateStructured,
  progress?: LessonProgress | z.infer<typeof planCheckpointSchema>,
  checkpoint?: (
    step:
      'generating' | 'checking_practice' | 'auditing' | 'revising' | 'publishing' | 'review_failed',
    progress: LessonProgress | z.infer<typeof planCheckpointSchema>,
  ) => Promise<void>,
  candidates: MaterialHint[] = [],
  publicCandidates?: PublicLessonSources,
) {
  const previous = progress && 'initial' in progress ? progress : undefined;
  let plan = progress?.plan;
  // A previously checkpointed legacy course can finish using the draft it actually authored.
  if (!plan && !previous) {
    const { output, ...call } = await planJudgment(input.materials, ctx, signal, generate);
    plan = { output, call: callSchema.parse(call) };
    await checkpoint?.('generating', { plan });
  }
  let sourceSelection = progress?.sourceSelection;
  if (publicCandidates && plan && !sourceSelection) {
    const selected = await selectLessonSources(
      {
        exercise: input.materials.exercise ?? input.materials.skill,
        criteria: input.materials.criteria,
        judgment: plan.output.judgment,
      },
      publicCandidates.hits,
      ctx,
      signal,
      generate,
    );
    sourceSelection = {
      passages: selected.passages,
      call: selected.call && callSchema.parse(selected.call),
    };
    await checkpoint?.('generating', { plan, sourceSelection });
  }
  const retrieval =
    publicCandidates && sourceSelection
      ? publicLessonSourcesSchema.parse({
          ...publicCandidates,
          hits: sourceSelection.passages.map((n) => publicCandidates.hits[n - 1]),
        })
      : input.retrieval;
  const teaching = publicCandidates
    ? {
        ...input.materials,
        passages: retrieval.hits.map((h, i) => ({ number: i + 1, title: h.title, text: h.text })),
      }
    : input.materials;
  let hints = progress?.selectedHints;
  if (plan && candidates.length && !hints && !previous) {
    hints = await matchMaterialHints(
      candidates,
      [input.materials.skill, input.materials.exercise, plan.output.judgment]
        .filter(Boolean)
        .join(' '),
      ctx,
      signal,
      generate,
    );
    await checkpoint?.('generating', {
      plan,
      selectedHints: hints,
      ...(sourceSelection && { sourceSelection }),
    });
  }
  const authorMaterials = hints?.length
    ? { ...teaching, personalAngles: hints.map((h) => h.focus) }
    : teaching;
  const save = (
    step: 'auditing' | 'revising' | 'publishing' | 'review_failed' | 'checking_practice',
    state: LessonProgress,
  ) =>
    checkpoint?.(step, {
      ...state,
      ...(plan && { plan }),
      ...(hints && { selectedHints: hints }),
      ...(sourceSelection && { sourceSelection }),
    });
  let initial = previous?.initial;
  if (!initial) {
    const { output, ...call } = await generateLesson(
      authorMaterials,
      ctx,
      signal,
      generate,
      undefined,
      plan?.output,
    );
    initial = { output, call: callSchema.parse(call) };
    await save('auditing', { initial });
  }
  let audit = previous?.audit;
  if (!audit) {
    const { output, ...call } = await auditLesson(
      teaching,
      initial.output,
      ctx,
      signal,
      generate,
      undefined,
      plan?.output.timeFocus,
    );
    audit = { output, call: callSchema.parse(call) };
    await save(audit.output.edits.length ? 'revising' : 'publishing', { initial, audit });
  }
  let final = initial;
  let finalAudit = audit;
  const revisions: z.infer<typeof revisionPass>[] =
    previous?.revisions ?? (previous?.revised ? [{ draft: previous.revised }] : []);
  for (let index = 0; finalAudit.output.edits.length; index++) {
    if (index >= maxRevisions) {
      const passes = [
        { draft: initial, audit },
        ...revisions.map((pass) => ({ draft: pass.draft, audit: pass.audit })),
      ];
      const chosen = passes[publishableDraftIndex(passes.map((pass) => pass.audit?.output))];
      if (!chosen?.audit) {
        // Keep the rejected versions inspectable until a learner explicitly retries from a fresh draft.
        await save('review_failed', { initial, audit, revisions });
        throw new LessonQualityError('The course still requires corrections.');
      }
      // Every criterion is taught; the remaining comments are published as notes, not a veto.
      final = chosen.draft;
      finalAudit = chosen.audit;
      break;
    }
    let pass = revisions[index];
    if (!pass) {
      const { output, ...call } = await generateLesson(
        authorMaterials,
        ctx,
        signal,
        generate,
        {
          draft: final.output,
          edits: finalAudit.output.edits,
        },
        plan?.output,
      );
      pass = { draft: { output, call: callSchema.parse(call) } };
      revisions.push(pass);
      await save('auditing', { initial, audit, revisions });
    }
    final = pass.draft;
    if (!pass.audit) {
      const { output, ...call } = await auditLesson(
        teaching,
        final.output,
        ctx,
        signal,
        generate,
        finalAudit.output.edits,
        plan?.output.timeFocus,
      );
      pass.audit = { output, call: callSchema.parse(call) };
      await save(output.edits.length ? 'revising' : 'publishing', {
        initial,
        audit,
        revisions,
      });
    }
    finalAudit = pass.audit;
  }
  const { output, call } = final;
  const review = locateReviewNotes(output, finalAudit.output.edits);
  const question = review.practiceDisputed
    ? undefined
    : (output.practice[0] ?? output.steps.find((s) => s.check)?.check);
  let transfer = previous?.transfer;
  let solution = previous?.solution;
  // A legacy review may have kept a choice without solving it independently.
  const needsChoiceCheck =
    question?.kind === 'single_choice' &&
    transfer?.output.verdict === 'keep' &&
    (!solution || transfer.output.selectedOption === undefined);
  if (question && plan?.output.variation && (!transfer || needsChoiceCheck)) {
    await save('checking_practice', { initial, audit, revisions, ...(solution && { solution }) });
    if (question.kind === 'single_choice' && !solution) {
      const result = await solveChoice(question.prompt, ctx, signal, generate);
      solution = { output: result.output, call: callSchema.parse(result) };
      await save('checking_practice', { initial, audit, revisions, ...(solution && { solution }) });
    }
    const result = await checkTransfer(
      {
        judgment: plan.output.judgment,
        learnerGoal: input.materials.learnerGoal,
        exercise: input.materials.exercise,
        criteria: input.materials.criteria,
        sequence: input.materials.sequence,
        blindSolution: solution?.output,
      },
      output,
      question,
      ctx,
      signal,
      generate,
    );
    transfer = { output: result.output, call: callSchema.parse(result) };
    await save('checking_practice', {
      initial,
      audit,
      revisions,
      transfer,
      ...(solution && { solution }),
    });
  }
  const selectedOption = transfer?.output.selectedOption;
  const agreesWithKey =
    question?.kind !== 'single_choice' ||
    (selectedOption != null && question.options[selectedOption - 1] === question.answer);
  let choiceCheck = previous?.choiceCheck;
  if (
    question?.kind === 'single_choice' &&
    solution &&
    transfer?.output.verdict === 'keep' &&
    agreesWithKey &&
    !choiceCheck
  ) {
    const result = await checkChoice(
      question.prompt,
      question.answer,
      solution.output,
      ctx,
      signal,
      generate,
    );
    choiceCheck = { output: result.output, call: callSchema.parse(result) };
  }
  if (transfer)
    await save('publishing', {
      initial,
      audit,
      revisions,
      transfer,
      ...(solution && { solution }),
      ...(choiceCheck && { choiceCheck }),
    });
  const keepPractice =
    !review.practiceDisputed &&
    (!plan ||
      (plan.output.variation !== null &&
        transfer?.output.verdict === 'keep' &&
        agreesWithKey &&
        (question?.kind !== 'single_choice' || choiceCheck?.output.verdict === 'consistent')));
  const steps = output.steps.map(({ sourceNumbers, check, ...step }, i) => ({
    ...(keepPractice && check && { check }),
    ...step,
    id: 'step-' + (i + 1),
    sourcePassageIds: [...new Set(sourceNumbers.map((n) => retrieval.hits[n - 1]!.passageId))],
  }));
  const previousTopic = input.materials.sequence?.previous;
  const content = lessonSchema.parse({
    ...(previousTopic?.lesson && {
      previousLesson: { id: previousTopic.lesson.id, title: previousTopic.title },
    }),
    ...output,
    ...(review.notes.length && { reviewNotes: review.notes }),
    ...(hints?.length && { personalReferences: hints }),
    ...(input.selectedTopic && { selectedTopic: input.selectedTopic }),
    ...(plan && { independentJudgment: plan.output.judgment }),
    practice: keepPractice ? output.practice : [],
    skillId: input.skillId,
    ...(input.materials.exercise && {
      target: { exercise: input.materials.exercise, criteria: input.materials.criteria },
    }),
    steps,
    sourcePassageIds: [...new Set(steps.flatMap((s) => s.sourcePassageIds))],
  });
  return {
    content,
    retrieval,
    sourceSelection,
    call,
    initial,
    audit,
    finalAudit,
    revisions,
    plan,
    transfer,
    solution,
    choiceCheck,
  };
}
