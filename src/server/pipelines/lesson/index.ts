import { z } from 'zod';
import { getEnv } from '../../env';
import { generationConfig } from '../../ai/config';
import { lessonEvidenceVersion } from '../../agents/tutor/lesson-evidence';
import {
  checkClaims,
  mergeClaims,
  proofSchema,
  lessonDigest,
  listeningPrompt,
  challengePrompt,
  type LessonProof,
} from '../../agents/tutor/claims';
import { exampleIssues } from '../../agents/tutor/worked-example';
import { deriveExpectations, referenceSchema } from '../../agents/tutor/independent';
import { lessonAuditPrompt, lessonTimingAuditPrompt } from '../../agents/tutor/prompts';
import { callSchema, reviewRecord, compareReviews, type Shadow } from './parallel-audit';
import { retainedChecks, linkedEdits } from '../../agents/tutor/audit-links';
import { lessonSchema } from '../../../lib/lesson';
import { reviewWidget, widgetReviewSchema } from '../../agents/tutor/widget-review';
import { localRevisionBlocker, tryLocalLessonRevision } from '../../agents/tutor/local-revision';
import { auditLesson, generateLesson, type LessonMaterials } from '../../agents/tutor';
import { auditOpening, openingAuditSchema, openingReady } from '../../agents/tutor/opening';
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
import { draftSchema, type LessonAudit, openingDraftSchema } from '../../agents/tutor/schema';
import type { generateStructured } from '../../ai';
import type { CallContext } from '../../ai/call-record';
import type { KnowledgeCard } from '../../content/knowledge-card';
import type { RoleConfig } from '../../content/role-config';
import {
  selectLessonSources,
  selectedPassagesSchema,
  sourceCandidates,
} from '../../agents/tutor/select-sources';
import {
  publicLessonSourcesSchema,
  type PublicLessonSources,
} from '../../retrieval/retrieval-snapshot';
import { searchKnowledgeCards, tokenize } from '../../retrieval/search-knowledge-cards';
import {
  criteriaCovered,
  draftQuotes,
  locateReviewNotes,
  publishableDraftIndex,
} from '../../domain/lesson-review';
import { widgetReviewText } from '../../domain/lesson-widget';
import { generateWidget } from '../../agents/tutor/widget';
import { ModelCallError, isCredentialFailure } from '../../ai/types';
import { lessonWidgetSchema, usableCues } from '../../../lib/lesson-widget';
import { splitSentences } from '../../../lib/narration-sentences';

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
    teachingBasis?: LessonMaterials['teachingBasis'];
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
      ...(route.teachingBasis && { teachingBasis: route.teachingBasis }),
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
const planned = z.object({ output: judgmentPlanSchema, call: callSchema });
const selectedHints = z.array(materialHintSchema).max(2).optional();
const selectionSchema = z.object({ passages: selectedPassagesSchema, call: callSchema.nullable() });
const authored = z.object({ output: draftSchema, call: callSchema });
const audited = reviewRecord.extend({
  proof: proofSchema.optional(),
  comparison: z.object({ primary: reviewRecord, other: reviewRecord }).optional(),
});
const stamp = z.string().regex(/^[a-f0-9]{64}$/);
const openingProgress = {
  verification: z.object({ scope: stamp, digest: stamp }).optional(),
  reference: z.object({ output: referenceSchema, call: callSchema }).optional(),
  opening: z.object({ output: openingDraftSchema, call: callSchema }).optional(),
  openingAudit: z.object({ output: openingAuditSchema, call: callSchema }).nullable().optional(),
};
export const planCheckpointSchema = z.object({
  // The combination has been validated but has not passed independent review yet.
  pendingDraft: authored.optional(),
  plan: planned,
  selectedHints,
  sourceSelection: selectionSchema.optional(),
  ...openingProgress,
});
const reviewedQuestion = z.object({ output: transferSchema, call: callSchema });

/** The widget generated for the planned step, or why the step keeps its static content (O1-25). */
const widgetAttempt = z.union([
  z.object({ widget: lessonWidgetSchema, invocationId: z.uuid() }),
  z.object({
    rejected: z.string().min(1).max(40),
    /** Which field or element failed the check, for diagnosis; never widget content. */
    detail: z.string().max(200).optional(),
    invocationId: z.uuid().optional(),
  }),
]);
const revisionPass = z.object({
  draft: authored,
  audit: audited.optional(),
  local: z.literal(true).optional(),
  reason: z.string().max(40).optional(),
});
const maxRevisions = 2;

export class LessonQualityError extends Error {}
export class PracticeDeferred extends Error {}

export const lessonProgressSchema = z.object({
  pendingVerification: z
    .object({
      draftId: z.uuid(),
      listening: proofSchema.shape.listening.optional(),
      proof: proofSchema.optional(),
      whole: reviewRecord.optional(),
      comparison: reviewRecord.optional(),
    })
    .optional(),
  ...openingProgress,
  plan: planned.optional(),
  selectedHints,
  sourceSelection: selectionSchema.optional(),
  transfer: reviewedQuestion.optional(),
  choiceCheck: z.object({ output: choiceCheckSchema, call: callSchema }).optional(),
  solution: z.object({ output: choiceSolutionSchema, call: callSchema }).optional(),
  initial: authored,
  widget: widgetAttempt.optional(),
  detached: z.literal(true).optional(),
  widgetReview: z
    .object({ output: widgetReviewSchema, call: callSchema, draftId: z.uuid() })
    .optional(),
  revised: authored.optional(),
  audit: audited.optional(),
  revisions: z.array(revisionPass).max(maxRevisions).optional(),
});
type LessonProgress = z.infer<typeof lessonProgressSchema>;
type OpeningProgress = Pick<LessonProgress, 'opening' | 'openingAudit'>;

type Checkpoint = LessonProgress | z.infer<typeof planCheckpointSchema>;

function checkpointDigest(state: Checkpoint, scope: string) {
  return lessonDigest([scope, { ...state, verification: undefined }]);
}

function validStamp(state: Checkpoint) {
  return state.verification?.digest === checkpointDigest(state, state.verification?.scope ?? '');
}

/** Use the same publication boundary for visible previews and timing. */
export function lessonPreview(step: string, state: Checkpoint, staged: boolean, verified: boolean) {
  const strict = verified || !!state.verification;
  if (step === 'generating' || (step === 'auditing' && 'initial' in state && !state.audit)) {
    if (
      !strict &&
      staged &&
      !('pendingVerification' in state && state.pendingVerification) &&
      state.openingAudit &&
      openingReady(state.openingAudit.output)
    )
      return state.opening?.output.steps[0];
    return;
  }
  if (
    (step !== 'checking_practice' && step !== 'publishing') ||
    !('initial' in state) ||
    state.revised ||
    state.pendingVerification ||
    !hasCurrentLessonAudits(state)
  )
    return;
  const { draft, audit } = state.revisions?.at(-1) ?? { draft: state.initial, audit: state.audit };
  if (strict && (!validStamp(state) || !audit?.proof || audit.proof.problems.length)) return;
  if (audit && !audit.output.edits.length && publishableDraftIndex([audit.output]) === 0)
    return draft.output.steps[0];
}

function optionalDraftFailure(error: unknown) {
  return (
    error instanceof ModelCallError &&
    ['truncated', 'invalid_schema', 'invalid_json', 'empty_content', 'unexpected_finish'].includes(
      error.code,
    )
  );
}

// An optional question can be removed without losing any of the default teaching.
function optionalQuestionOnly(
  draft: LessonProgress['initial']['output'],
  edit: LessonAudit['edits'][number],
) {
  const { field, quote } = edit;
  // A specific teaching location wins over a coincidental textual match.
  // JSON-escaped diagram labels may not be found by plain substring search.
  if (field) return /^question-[1-9]\d*\./u.test(field);
  return (
    !draftQuotes(
      { ...draft, practice: [], steps: draft.steps.map((s) => ({ ...s, check: undefined })) },
      quote,
    ) && draftQuotes(draft, quote)
  );
}

// A published lesson is read from its immutable record. These checks apply
// only to unfinished work: no new decision may rely on an older review chain.
export function hasCurrentLessonAudits(progress: LessonProgress) {
  const revisions = progress.revisions ?? [];
  if (!progress.audit && (progress.revised || revisions.length)) return false;
  return [progress.audit, ...revisions.map((pass) => pass.audit)].every((audit) => {
    if (!audit) return true;
    const ref = audit.call.promptRef;
    const expected = ref.startsWith(lessonTimingAuditPrompt.id)
      ? lessonTimingAuditPrompt.version
      : lessonAuditPrompt.version;
    return (
      /^tutor\.lesson\.audit(?:\.[\w-]+)*@(\d+)(?:[-.]\d+)*#[a-f0-9]+$/u.exec(ref)?.[1] === expected
    );
  });
}

/** Never revive a draft with a known or unclassified defect in its teaching. */
export function hasPublishableReview(progress: LessonProgress) {
  if (!hasCurrentLessonAudits(progress) || progress.plan?.output.requiresWidget) return false;
  const audits = [
    progress.audit,
    ...(progress.revisions ?? []).map((pass) =>
      pass.local && pass.audit?.output.edits.length ? undefined : pass.audit,
    ),
  ];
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
  localRevision = false,
  staged = false,
  independent = false,
  verified = false,
  shadow: Shadow = 'off',
  practiceDeadline?: AbortSignal,
) {
  // Bind partial and complete checks to one owner/job, immutable materials
  // and policy. The digest is an invalidation key, never an authorization.
  const comparing = shadow !== 'off';
  const scope =
    verified || comparing
      ? lessonDigest([
          'lesson-check-v2',
          verified,
          shadow,
          'ownerId' in ctx ? ctx.ownerId : ctx.evalRunId,
          ctx.related,
          ctx.expectedLessonProvider,
          input,
          candidates,
          publicCandidates,
          localRevision,
          staged,
          independent,
          listeningPrompt,
          challengePrompt,
          lessonAuditPrompt,
          lessonTimingAuditPrompt,
          lessonEvidenceVersion,
          getEnv().DEEPSEEK_MODEL,
          Object.entries(generationConfig).filter(([key]) => key.startsWith('lesson.')),
        ])
      : undefined;
  if (
    progress &&
    (scope || progress.verification) &&
    (progress.verification?.scope !== scope || !validStamp(progress))
  )
    progress = undefined;
  if (scope && checkpoint) {
    const write = checkpoint;
    let writes = Promise.resolve();
    checkpoint = (step, state) => {
      // Take a snapshot before the next branch mutates the working state.
      const snapshot = structuredClone(state);
      snapshot.verification = { scope, digest: checkpointDigest(snapshot, scope) };
      writes = writes.then(() => write(step, snapshot));
      return writes;
    };
  }
  if (
    (verified || comparing) &&
    progress &&
    'initial' in progress &&
    [progress.audit, ...(progress.revisions ?? []).map((r) => r.audit)].some(
      (a) => a && ((verified && !a.proof) || (comparing && !a.comparison)),
    )
  )
    progress = undefined;
  if (
    progress?.plan?.output.workedExample &&
    exampleIssues(progress.plan.output.workedExample).length
  )
    progress = undefined;
  if (progress && 'initial' in progress && !hasCurrentLessonAudits(progress)) {
    // Keep the selected materials and example, but never revive a rejected
    // version without the checks and unresolved obligations that went with it.
    progress = progress.plan?.output.workedExample
      ? {
          plan: progress.plan,
          selectedHints: progress.selectedHints,
          sourceSelection: progress.sourceSelection,
        }
      : undefined;
  }
  const previous = progress && 'initial' in progress ? progress : undefined;
  let widget = previous?.widget;
  let detached = previous?.detached;
  let widgetReview = previous?.widgetReview;
  let plan = progress?.plan;
  let sourceSelection = progress?.sourceSelection;
  const shortlist =
    verified && publicCandidates
      ? sourceCandidates(
          publicCandidates.hits,
          input.materials.criteria.map((criterion, index) => ({
            criterion: index + 1,
            basis: criterion,
            condition: input.materials.exercise ?? input.materials.skill,
            counterexample: '',
            remedy: '',
          })),
        )
      : undefined;
  // A previously checkpointed legacy course can finish using the draft it actually authored.
  if (!plan && !previous) {
    // Present the frozen evidence before the worked example. One response
    // binds the original candidate IDs and the plan to the same snapshot.
    const { output, ...call } = await planJudgment(
      input.materials,
      ctx,
      signal,
      generate,
      shortlist,
    );
    plan = { output, call: callSchema.parse(call) };
    if (shortlist && output.selections)
      sourceSelection = { passages: output.selections, call: plan.call };
    await checkpoint?.('generating', { plan, ...(sourceSelection && { sourceSelection }) });
  }
  if (publicCandidates && plan && !sourceSelection) {
    const selected = await selectLessonSources(
      {
        exercise: input.materials.exercise ?? input.materials.skill,
        criteria: input.materials.criteria,
        judgment: plan.output.judgment,
        boundaries: plan.output.boundaries,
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
  let reference = progress?.reference;
  // This extra paid call is opt-in. Keep it separate from the author, wait for both
  // to settle on cancellation, and preserve the verified shape across rechecks.
  const author = async (...args: Parameters<typeof generateLesson>) => {
    if (!independent || reference) return generateLesson(...args);
    const [writing, solving] = await Promise.allSettled([
      generateLesson(...args),
      deriveExpectations(teaching, ctx, signal, generate),
    ]);
    signal?.throwIfAborted();
    if (solving.status === 'rejected') throw solving.reason;
    const { output, ...call } = solving.value;
    reference = { output, call: callSchema.parse(call) };
    if (writing.status === 'rejected') throw writing.reason;
    return writing.value;
  };
  const openingProgress: OpeningProgress = {
    ...(progress?.opening && { opening: progress.opening }),
    ...(progress?.openingAudit !== undefined && { openingAudit: progress.openingAudit }),
  };
  let assembledFromOpening = Boolean(previous?.opening);
  let pendingVerification = previous?.pendingVerification;
  const save = (
    step: 'auditing' | 'revising' | 'publishing' | 'review_failed' | 'checking_practice',
    state: LessonProgress,
  ) =>
    checkpoint?.(step, {
      ...(pendingVerification && { pendingVerification }),
      ...(widget && { widget }),
      ...(detached && { detached }),
      ...(widgetReview && { widgetReview }),
      ...(assembledFromOpening && openingProgress),
      ...(reference && { reference }),
      ...state,
      ...(plan && { plan }),
      ...(hints && { selectedHints: hints }),
      ...(sourceSelection && { sourceSelection }),
    });
  let initial = previous?.initial;
  if (!initial && staged && plan) {
    let pendingDraft = progress && 'pendingDraft' in progress ? progress.pendingDraft : undefined;
    // Either parallel call can finish first. Serialize writes so a slower checkpoint
    // cannot erase the peer's result. Neither checkpoint is a publication.
    let writes = Promise.resolve();
    const checkpointOpening = () => {
      writes = writes.then(() =>
        checkpoint?.('generating', {
          plan: plan!,
          ...(sourceSelection && { sourceSelection }),
          ...(hints && { selectedHints: hints }),
          ...openingProgress,
          ...(reference && { reference }),
          ...(pendingDraft && { pendingDraft }),
        }),
      );
      return writes;
    };
    if (!openingProgress.opening) {
      try {
        const { output, ...call } = await author(
          authorMaterials,
          ctx,
          signal,
          generate,
          undefined,
          plan.output,
          'opening',
        );
        openingProgress.opening = {
          output: openingDraftSchema.parse(output),
          call: callSchema.parse(call),
        };
        await checkpointOpening();
      } catch (error) {
        if (!optionalDraftFailure(error)) throw error;
      }
    }
    const opening = openingProgress.opening;
    if (opening) {
      const reviewOpening = async () => {
        if (openingProgress.openingAudit !== undefined) return;
        try {
          const { output, ...call } = await auditOpening(
            teaching,
            opening.output.steps[0],
            ctx,
            signal,
            generate,
          );
          openingProgress.openingAudit = { output, call: callSchema.parse(call) };
        } catch (error) {
          if (!optionalDraftFailure(error)) throw error;
          openingProgress.openingAudit = null;
        }
        await checkpointOpening();
      };
      const continueDraft = async () => {
        if (pendingDraft) return pendingDraft;
        const { output, ...call } = await author(
          authorMaterials,
          ctx,
          signal,
          generate,
          undefined,
          plan.output,
          {
            opening: opening.output.steps[0],
          },
        );
        pendingDraft = {
          output: draftSchema.parse({
            ...output,
            steps: [...opening.output.steps, ...output.steps],
          }),
          call: callSchema.parse(call),
        };
        // With the audit already saved we can move directly to the whole-draft checkpoint.
        if (openingProgress.openingAudit === undefined) await checkpointOpening();
        return pendingDraft;
      };
      // Wait for both calls to settle before returning, including on a retryable failure.
      const [reviewed, continued] = await Promise.allSettled([reviewOpening(), continueDraft()]);
      signal?.throwIfAborted();
      if (reviewed.status === 'rejected') throw reviewed.reason;
      if (continued.status === 'rejected') {
        if (!optionalDraftFailure(continued.reason)) throw continued.reason;
      } else {
        initial = continued.value;
        assembledFromOpening = true;
      }
    }
  }
  if (!initial) {
    const { output, ...call } = await author(
      authorMaterials,
      ctx,
      signal,
      generate,
      undefined,
      plan?.output,
    );
    initial = { output, call: callSchema.parse(call) };
  }
  if (!previous) await save('auditing', { initial });
  // One widget per lesson, written by a separate call for the step the author planned it on.
  const plannedAt = initial.output.steps.findIndex((step) => step.widgetPlan);
  const widgetStep = initial.output.steps[plannedAt];
  const openingConcerns = Object.entries(openingProgress.openingAudit?.output ?? {})
    .filter(([, check]) => !check.ok)
    .map(([name, check]) => ({ name, reason: check.reason }));
  let audit = previous?.audit;
  const initialDraft = initial;
  type Review = z.infer<typeof audited>;
  const checkedAudit = async (
    draft: z.infer<typeof authored>,
    whole: (mode: 'classic' | 'tightened' | 'grouped') => Promise<Review>,
    current: () => LessonProgress,
    prior?: LessonProof,
  ): Promise<Review> => {
    if (!verified && !comparing) return whole('classic');
    const draftId = draft.call.invocationId;
    const pending: NonNullable<LessonProgress['pendingVerification']> =
      pendingVerification?.draftId === draftId ? pendingVerification : { draftId };
    pendingVerification = pending;
    // Only a merged result may enter an audited draft. On interruption preserve
    // independent branches, never expose a partial verification as a preview.
    let queue = Promise.resolve();
    const persist = () => {
      queue = queue.then(() => save('auditing', current()));
      return queue;
    };
    const settled = await Promise.allSettled([
      (async () => {
        if (!pending.whole) {
          pending.whole = await whole('classic');
          await persist();
        }
      })(),
      (async () => {
        if (shadow !== 'off' && !pending.comparison) {
          pending.comparison = await whole(shadow);
          await persist();
        }
      })(),
      (async () => {
        if (verified && !pending.proof) {
          pending.proof = await checkClaims(
            teaching,
            draft.output,
            plan?.output,
            ctx,
            signal,
            generate,
            prior,
            async (value) => {
              pending.listening = value;
              await persist();
            },
            pending.listening,
          );
          await persist();
        }
      })(),
    ]);
    signal?.throwIfAborted();
    for (const result of settled) if (result.status === 'rejected') throw result.reason;
    const review = comparing ? compareReviews(pending.whole!, pending.comparison!) : pending.whole!;
    const merged = verified ? mergeClaims(review, pending.proof!, draft.output) : review;
    pendingVerification = undefined;
    return merged;
  };
  const initialReview = async (linked?: Parameters<typeof auditLesson>[7]) =>
    checkedAudit(
      initialDraft,
      async (mode) => {
        const { output, assessments, ...call } = await auditLesson(
          teaching,
          initialDraft.output,
          ctx,
          signal,
          generate,
          undefined,
          plan?.output.timeFocus,
          linked,
          assembledFromOpening ? openingConcerns : undefined,
          plan?.output,
          reference?.output.expectations,
          mode,
        );
        return { output, assessments, call: callSchema.parse(call) };
      },
      () => ({ initial: initialDraft }),
    );
  const buildWidget = async () => {
    if (widget || plan?.output.visualExperiment !== 'widget' || !widgetStep?.widgetPlan) return;
    try {
      widget = await generateWidget(
        teaching,
        widgetStep.widgetPlan,
        {
          title: widgetStep.title,
          body: widgetStep.body,
          narration: widgetStep.narration,
          ...(widgetStep.diagram && { caption: widgetStep.diagram.caption }),
        },
        plan.output,
        ctx,
        signal,
        generate,
      );
    } catch (error) {
      // A failed widget leaves the step static; cancellation and account errors still stop the job.
      if (
        !(error instanceof ModelCallError) ||
        isCredentialFailure(error) ||
        error.code === 'cancelled' ||
        error.code === 'lesson_provider_changed' ||
        signal?.aborted
      )
        throw error;
      widget = { rejected: 'generation_failed' };
    }
  };
  if (
    localRevision &&
    !audit &&
    !widget &&
    plan?.output.visualExperiment === 'widget' &&
    widgetStep?.widgetPlan
  )
    detached = true;
  if (detached) {
    let writes = Promise.resolve();
    const persist = () => {
      writes = writes.then(() =>
        save('auditing', { initial: initialDraft, ...(audit && { audit }) }),
      );
      return writes;
    };
    const results = await Promise.allSettled([
      (async () => {
        if (!widget) {
          await buildWidget();
          await persist();
        }
      })(),
      (async () => {
        if (!audit) {
          audit = await initialReview();
          await persist();
        }
      })(),
    ]);
    signal?.throwIfAborted();
    for (const r of results) if (r.status === 'rejected') throw r.reason;
  } else if (!widget) {
    await buildWidget();
    if (widget) await save('auditing', { initial, widget });
  }
  const generated = widget && 'widget' in widget ? widget.widget : undefined;
  const widgetText = generated && widgetReviewText(generated);
  // An audit comment that quotes only the widget rejects the widget instead of revising the text.
  const widgetOnly = (draft: typeof initial.output, edit: Review['output']['edits'][number]) =>
    (!edit.field || edit.field.endsWith('.widget')) &&
    Boolean(widgetText?.includes(edit.quote)) &&
    !draftQuotes(draft, edit.quote);
  const teachingEdits = (pass: { draft: typeof initial; audit?: typeof audit }) =>
    (pass.audit?.output.edits ?? []).filter(
      (edit) => edit.related?.length || !widgetOnly(pass.draft.output, edit),
    );
  let widgetDropped = false;
  // The widget was written for one step. A revision that moves the plan to another step (new
  // position and new title) leaves it out; one that rewords the plan on the same step keeps it for
  // the re-review, which reads the widget's configuration and drops it if it no longer fits.
  const widgetIndex = (draft: typeof initial.output) => {
    const index = draft.steps.findIndex((step) => step.widgetPlan);
    const step = draft.steps[index];
    const same = step !== undefined && (index === plannedAt || step.title === widgetStep?.title);
    return generated && !widgetDropped && same ? index : -1;
  };
  const reviewedWidget = (draft: typeof initial.output) => {
    const index = widgetIndex(draft);
    return generated && index >= 0 ? { index, widget: generated } : undefined;
  };
  if (!audit) {
    audit = await initialReview(reviewedWidget(initial.output));
    const edits = teachingEdits({ draft: initial, audit });
    await save(edits.length ? 'revising' : 'publishing', {
      initial,
      audit,
      ...(widget && { widget }),
    });
  }
  widgetDropped ||= audit.output.edits.some((edit) => widgetOnly(initial.output, edit));
  let final = initial;
  let finalAudit = audit;
  let finalEdits = teachingEdits({ draft: initial, audit });
  const revisions: z.infer<typeof revisionPass>[] =
    previous?.revisions ?? (previous?.revised ? [{ draft: previous.revised }] : []);
  const hasBlocker = () =>
    finalAudit.output.moreIssues === true ||
    finalAudit.output.rechecks?.some((r) => r.outcome === 'open' || r.outcome === 'uncertain') ||
    !criteriaCovered(finalAudit.output) ||
    finalEdits.some(
      (e) =>
        e.severity !== 'polish' && (e.related?.length || !optionalQuestionOnly(final.output, e)),
    );
  for (let index = 0; hasBlocker(); index++) {
    if (index >= maxRevisions) {
      const passes = [
        { draft: initial, audit },
        ...revisions.map((pass) => ({
          draft: pass.draft,
          audit: pass.local && pass.audit?.output.edits.length ? undefined : pass.audit,
        })),
      ];
      const chosen = passes[publishableDraftIndex(passes.map((pass) => pass.audit?.output))];
      if (!chosen?.audit) {
        // Keep the rejected versions inspectable until a learner explicitly retries from a fresh draft.
        await save('review_failed', { initial, audit, revisions });
        throw new LessonQualityError('The course still requires corrections.');
      }
      // Only independently reviewed, covered drafts without blocking edits qualify.
      final = chosen.draft;
      finalAudit = chosen.audit;
      finalEdits = teachingEdits(chosen);
      break;
    }
    let pass = revisions[index];
    if (!pass) {
      // A second critical finding in the field just patched may be worded
      // differently. Let the author reconcile it with the rest of the lesson.
      const prior = index === 1 ? audit.output.edits : [];
      const preserve =
        index === 1
          ? retainedChecks(teachingEdits({ draft: initial, audit }), finalAudit.output.rechecks)
          : undefined;
      const repeatedLocal =
        revisions[index - 1]?.local &&
        (finalAudit.output.rechecks?.some(
          (r) => r.outcome === 'open' || r.outcome === 'uncertain',
        ) ||
          finalEdits.some((edit) =>
            prior.some(
              (p) =>
                p.instruction === edit.instruction ||
                (edit.severity === 'critical' &&
                  p.severity === 'critical' &&
                  edit.field !== undefined &&
                  p.field === edit.field),
            ),
          ));
      const blocker = !localRevision
        ? 'legacy'
        : repeatedLocal
          ? 'repeat_local'
          : localRevisionBlocker(final.output, { ...finalAudit.output, edits: finalEdits });
      const patched = !blocker
        ? await tryLocalLessonRevision(
            authorMaterials,
            final.output,
            { ...finalAudit.output, edits: finalEdits },
            ctx,
            signal,
            generate,
            plan?.output,
            preserve,
          )
        : undefined;
      const { output, ...call } =
        patched ??
        (await generateLesson(
          authorMaterials,
          ctx,
          signal,
          generate,
          {
            draft: final.output,
            edits: finalEdits,
            preserve,
          },
          plan?.output,
        ));
      pass = {
        draft: { output, call: callSchema.parse(call) },
        ...(patched
          ? { local: true as const, reason: 'located' }
          : { reason: blocker ?? 'patch_rejected' }),
      };
      revisions.push(pass);
      await save('auditing', { initial, audit, revisions });
    }
    const unchanged = JSON.stringify(final.output) === JSON.stringify(pass.draft.output);
    final = pass.draft;
    if (unchanged && !pass.audit) {
      // The audited text is identical. Repeating that exact review cannot certify a fix.
      await save('review_failed', { initial, audit, revisions });
      throw new LessonQualityError('Revision did not change the rejected draft.');
    }
    if (!pass.audit) {
      pass.audit = await checkedAudit(
        final,
        async (mode) => {
          const { output, assessments, ...call } = await auditLesson(
            teaching,
            final.output,
            ctx,
            signal,
            generate,
            finalEdits,
            plan?.output.timeFocus,
            reviewedWidget(final.output),
            undefined,
            plan?.output,
            reference?.output.expectations,
            mode,
          );
          return { output, assessments, call: callSchema.parse(call) };
        },
        () => ({ initial, audit, revisions }),
        finalAudit.proof,
      );
      await save(teachingEdits(pass).length ? 'revising' : 'publishing', {
        initial,
        audit,
        revisions,
      });
    }
    finalAudit = pass.audit;
    widgetDropped ||= finalAudit.output.edits.some((edit) => widgetOnly(final.output, edit));
    finalEdits = teachingEdits({ draft: final, audit: finalAudit });
  }
  const { output, call } = final;
  if (
    verified &&
    (!finalAudit.proof ||
      finalAudit.proof.checks.length !== output.steps.length ||
      finalAudit.proof.listening.heard.length !== output.steps.length)
  ) {
    throw new LessonQualityError('Missing final verification');
  }
  if (detached && generated && widgetIndex(output) >= 0 && final === initial) {
    if (widgetReview?.draftId !== call.invocationId) {
      const result = await reviewWidget(
        teaching,
        output,
        widgetIndex(output),
        generated,
        ctx,
        signal,
        generate,
      );
      widgetReview = {
        output: result.output,
        call: callSchema.parse(result),
        draftId: call.invocationId,
      };
      await save('publishing', { initial, audit, revisions });
    }
    if (!widgetReview.output.matches) widgetDropped = true;
  }
  if (plan?.output.requiresWidget && widgetIndex(output) < 0) {
    await save('review_failed', { initial, audit, revisions });
    throw new LessonQualityError('The required interactive demonstration is not verified.');
  }
  const related = linkedEdits(output, finalEdits);
  if (!related) throw new LessonQualityError('Unresolved review location.');
  const review = locateReviewNotes(output, related);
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
  let choiceCheck = previous?.choiceCheck;
  const answerMatches = () => {
    const option = transfer?.output.selectedOption;
    return (
      question?.kind !== 'single_choice' ||
      (option != null && question.options[option - 1] === question.answer)
    );
  };
  let deferred = false;
  const practiceSignal =
    practiceDeadline && signal
      ? AbortSignal.any([practiceDeadline, signal])
      : (practiceDeadline ?? signal);
  // Only a fully reviewed lesson can reach this point. Reserve time to save
  // the teaching even if an optional verification stalls or fails.
  try {
    if (question && plan?.output.variation && (!transfer || needsChoiceCheck)) {
      await save('checking_practice', { initial, audit, revisions, ...(solution && { solution }) });
      if (question.kind === 'single_choice' && !solution) {
        const result = await solveChoice(question.prompt, ctx, practiceSignal, generate);
        solution = { output: result.output, call: callSchema.parse(result) };
        await save('checking_practice', {
          initial,
          audit,
          revisions,
          ...(solution && { solution }),
        });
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
        practiceSignal,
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
    const agreesWithKey = answerMatches();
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
        practiceSignal,
        generate,
        question.explanation,
        question.options,
      );
      choiceCheck = { output: result.output, call: callSchema.parse(result) };
    }
  } catch (error) {
    if (
      signal?.aborted ||
      (!(error instanceof PracticeDeferred) &&
        (!(error instanceof ModelCallError) ||
          error.code === 'lesson_provider_changed' ||
          isCredentialFailure(error) ||
          (error.code === 'cancelled' && !practiceDeadline?.aborted)))
    )
      throw error;
    deferred = true;
  }
  const agreesWithKey = answerMatches();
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
    !deferred &&
    !review.practiceDisputed &&
    (!plan ||
      (plan.output.variation !== null &&
        transfer?.output.verdict === 'keep' &&
        agreesWithKey &&
        (question?.kind !== 'single_choice' || choiceCheck?.output.verdict === 'consistent')));
  const practiceOutcome = review.practiceDisputed
    ? 'disputed'
    : deferred
      ? 'incomplete'
      : plan?.output.studyMode === 'observe'
        ? 'observe'
        : plan && !plan.output.variation
          ? 'no_variation'
          : !question
            ? 'author_omitted'
            : keepPractice
              ? 'kept'
              : transfer?.output.verdict === 'omit'
                ? (transfer.output.reasonCode ?? 'rejected')
                : !agreesWithKey
                  ? 'answer_conflict'
                  : choiceCheck?.output.verdict === 'conflict'
                    ? 'explanation'
                    : 'incomplete';
  const widgetAt = widgetIndex(output);
  const steps = output.steps.map(({ sourceNumbers, check, widgetPlan: _plan, ...step }, i) => ({
    ...(keepPractice && check && { check }),
    ...step,
    id: 'step-' + (i + 1),
    sourcePassageIds: [...new Set(sourceNumbers.map((n) => retrieval.hits[n - 1]!.passageId))],
    // Cues follow the published narration, which a revision may have reworded.
    ...(generated &&
      i === widgetAt && {
        widget: {
          ...generated,
          cues: usableCues(generated.config, generated.cues, splitSentences(step.narration).length),
        },
      }),
  }));
  const previousTopic = input.materials.sequence?.previous;
  const exercise = input.materials.exercise ?? input.materials.feedback?.question;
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
    ...(exercise?.trim() &&
      input.materials.criteria.length > 0 && {
        target: { exercise, criteria: input.materials.criteria },
      }),
    ...(input.materials.teachingBasis && { teachingBasis: input.materials.teachingBasis }),
    steps,
    sourcePassageIds: [...new Set(steps.flatMap((s) => s.sourcePassageIds))],
  });
  return {
    content,
    practiceOutcome,
    retrieval,
    sourceSelection,
    call,
    initial,
    reference,
    widget,
    widgetReview,
    detached,
    audit,
    finalAudit,
    revisions,
    plan,
    transfer,
    solution,
    choiceCheck,
    openingCall: openingProgress.opening?.call,
    openingReview: openingProgress.opening && {
      call: openingProgress.openingAudit?.call ?? null,
      failedChecks: openingConcerns,
      reusedInInitialDraft: assembledFromOpening,
    },
  };
}
