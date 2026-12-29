import { readInterview } from '../db/repositories/interviews';
import { createHash } from 'node:crypto';
import { and, desc, eq, isNotNull, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { lessonSchema, lessonSourceSchema, type LessonSource } from '../../lib/lesson';
import { getEnv } from '../env';
import { readDeepSeekKeySuffix } from '../db/repositories/deepseek-keys';
import { generationParams } from '../ai/config';
import {
  lessonAuditPrompt,
  lessonPrompt,
  lessonOpeningAuditPrompt,
  personalLessonVersion,
  publicLessonVersion,
  lessonRevisionPrompt,
  lessonTimingAuditPrompt,
} from '../agents/tutor/prompts';
import {
  choiceCheckPrompt,
  choiceSolutionPrompt,
  judgmentPrompt,
  transferPrompt,
} from '../agents/tutor/judgment';
import { independentPrompt } from '../agents/tutor/independent';
import { sourceSelectionPrompt } from '../agents/tutor/select-sources';
import { lessonPatchPrompt } from '../agents/tutor/local-revision';
import { widgetReviewPrompt } from '../agents/tutor/widget-review';
import { lessonOpeningPrompt } from '../agents/tutor/prompts';
import { lessonWidgetPrompt } from '../agents/tutor/widget';
import { lessonEvidence, lessonEvidenceVersion } from '../agents/tutor/lesson-evidence';
import { composeV2Prompt, sanityV2Prompt } from '../agents/tutor/compose-v2';
import { listeningPrompt, challengePrompt } from '../agents/tutor/claims';
import { findPublicLessonSources } from '../retrieval/search-knowledge-cards';
import {
  publicLessonSourcesSchema,
  lessonRetrievalSnapshotSchema,
  type PublicLessonSources,
} from '../retrieval/retrieval-snapshot';
import { loadKnowledgeCards } from '../content/load-knowledge-cards';
import {
  projectForVersion,
  projectCurriculum,
  personalTopicArea,
  personalSkillUnavailable,
  roleForProject,
  snapshotSchema,
  isInternetSnapshot,
} from './project-role';
import { retryFailedJob } from '../db/repositories/jobs';
import { readProject } from '../db/repositories/projects';
import { learningTasks, lessons, jobs, users } from '../db/schema';
import { AppError } from '../errors';
import type { LessonSequence, RouteNeighbor } from '../agents/tutor';
import { prepareLesson } from '../pipelines/lesson';
import type { ServiceContext } from './context';
import { enqueueJob } from './jobs';
import { routeRefreshStatus } from './project-refresh';
import { reviewDetail } from './review-detail';

import { materialHintSchema, type MaterialHint } from '../../lib/personal-materials';
import { availablePublicLesson } from './public-lessons';
import { materialCandidates } from './personal-materials';

export const lessonPrepJobType = 'lesson.prepare';
export const lessonJobType = 'lesson.generate';
const payload = z.strictObject({
  projectId: z.uuid(),
  source: lessonSourceSchema,
  roleVersion: z.string().min(1).optional(),
  basis: z.string().length(64),
  sourceHash: z.string().length(64).optional(),
});

export const lessonBriefSchema = z.strictObject({
  title: z.string().trim().min(1),
  text: z.string().trim().min(1).max(2400),
  pitfall: z.string().trim().min(1).optional(),
  reference: z.strictObject({
    title: z.string().trim().min(1),
    url: z.url({ protocol: /^https?$/ }),
    sourceVersion: z.string().trim().min(1),
  }),
});

const documentBinding = z.strictObject({
  resumeId: z.uuid().nullable(),
  jdId: z.uuid().nullable(),
});
const sequencedPayload = payload.extend({
  documents: documentBinding.optional(),
  staged: z.literal(true).optional(),
  brief: lessonBriefSchema.optional(),
  warmup: z
    .strictObject({ exercise: z.string().min(1), criteria: z.array(z.string().min(1)) })
    .optional(),
  previousLessonId: z.uuid().nullable(),
  materialCandidates: z.array(materialHintSchema).max(12).optional(),
});
export const lessonJobPayload = z.union([
  sequencedPayload.extend({ version: z.literal(5), publicCandidates: publicLessonSourcesSchema }),
  sequencedPayload.extend({ version: z.literal(4) }),
  payload.extend({ version: z.union([z.literal(2), z.literal(3)]).optional() }),
]);

async function lessonSequence(
  ctx: ServiceContext,
  projectId: string,
  topics: (RouteNeighbor & { skillId: string })[],
  index: number,
  pinned: string | null | undefined,
): Promise<LessonSequence | undefined> {
  const previous = topics[index - 1];
  const next = topics[index + 1];
  if (!previous && !next) return;
  const sequence: LessonSequence = {};
  if (next) sequence.next = { title: next.title, exercise: next.exercise };
  if (!previous) return sequence;
  sequence.previous = { title: previous.title, exercise: previous.exercise };
  // Null pins the absence of a published predecessor, including on a later retry.
  if (pinned === null) return sequence;
  const [row] = await ctx.db
    .select({ id: lessons.id, content: lessons.content })
    .from(lessons)
    .where(
      and(
        eq(lessons.ownerId, ctx.ownerId),
        eq(lessons.projectId, projectId),
        eq(lessons.skillId, previous.skillId),
        eq(lessons.source, { kind: 'skill', skillId: previous.skillId }),
        pinned ? eq(lessons.id, pinned) : undefined,
      ),
    )
    .orderBy(desc(lessons.createdAt), desc(lessons.id))
    .limit(1);
  if (pinned && !row) throw new AppError('not_found');
  if (row) {
    const course = lessonSchema.parse(row.content);
    sequence.previous.lesson = {
      id: row.id,
      teaching: course.steps.map(({ title, body, narration, diagram }) => ({
        title,
        body,
        narration,
        diagram,
      })),
      questions: [
        ...course.practice,
        ...course.steps.flatMap((s) => (s.check ? [s.check] : [])),
      ].map((q) => (q.kind === 'single_choice' ? [q.prompt, ...q.options].join('\n') : q.prompt)),
    };
  }
  return sequence;
}

async function findingInput(
  ctx: ServiceContext,
  projectId: string,
  source: Extract<LessonSource, { kind: 'finding' }>,
) {
  const [report, [task]] = await Promise.all([
    reviewDetail(ctx, projectId, source.reviewId),
    ctx.db
      .select()
      .from(learningTasks)
      .where(
        and(
          eq(learningTasks.ownerId, ctx.ownerId),
          eq(learningTasks.projectId, projectId),
          eq(learningTasks.originFindingId, source.findingId),
          eq(learningTasks.origin, 'finding'),
          eq(learningTasks.activity, 'learn'),
        ),
      ),
  ]);
  const question = report?.questions.find((q) => q.findings.some((f) => f.id === source.findingId));
  const entry = question?.findings.find((f) => f.id === source.findingId);
  if (
    !report ||
    !question ||
    !task ||
    entry?.action?.type !== 'learn' ||
    entry.issueType !== 'knowledge_gap'
  )
    throw new AppError('not_found');
  const quotes = entry.evidence
    .filter((e) => question.answerIds.includes(e.utteranceId))
    .map((e) => e.quote);
  if (!quotes.length) throw new AppError('not_found');
  const original = await readInterview(ctx, projectId, report.interviewId);
  const topic = original?.state.plan[question.main - 1];
  return {
    originalBasis: topic?.skillIds.includes(task.skillId) ? topic.practice : undefined,
    roleVersion: report.roleVersion,
    skillId: task.skillId,
    taskId: task.id,
    criterion: entry.criterion,
    material: question.material,
    feedback: {
      question: report.speech
        .filter((u) => question.questionIds.includes(u.id))
        .map((u) => u.text)
        .join('\n'),
      claim: entry.claim,
      quotes,
      instruction: task.instruction,
    },
  };
}

export async function resolveLesson(
  ctx: ServiceContext,
  projectId: string,
  source: LessonSource,
  inputVersion: 1 | 2 | 3 | 4 | 5 = 5,
  previousLessonId?: string | null,
  pinnedMaterials: MaterialHint[] | 'lookup' = 'lookup',
  pinnedSources?: PublicLessonSources,
  pinnedVersion?: string,
  pinnedDocuments?: z.infer<typeof documentBinding>,
) {
  const origin =
    source.kind === 'finding'
      ? await findingInput(ctx, projectId, source)
      : {
          skillId: source.skillId,
          taskId: null,
          feedback: null,
          roleVersion: pinnedVersion,
          originalBasis: undefined,
          criterion: null,
          material: undefined,
        };
  const project = origin.roleVersion
    ? await projectForVersion(ctx, projectId, origin.roleVersion)
    : await readProject(ctx, projectId);
  if (!project) throw new AppError('not_found');
  const snapshot = project.intakeSnapshot ? snapshotSchema.parse(project.intakeSnapshot) : null;
  const curriculum =
    snapshot && projectCurriculum(snapshot.plan, snapshot.bank, project.id, project.materialTopics);
  const role = curriculum?.role ?? (await roleForProject(project, project.materialTopics));
  const cards = pinnedSources ? [] : await loadKnowledgeCards(role);
  const groups = curriculum?.areas ?? [personalTopicArea(role.roleId, project.materialTopics)];
  // Adding an elective must not change the neighbors of an already requested core lesson.
  const personal = origin.skillId.startsWith(role.roleId + '.personal.');
  // A published group is immutable apart from the initial standalone question.
  // Keep neighbors within its group so changes in other sections cannot alter a queued lesson.
  const section =
    snapshot?.sections && groups.find((a) => a.topics.some((t) => t.skillId === origin.skillId));
  const topics = (section ? [section] : groups)
    .filter((a) => (personal ? a.areaId === 'personal' : a.areaId !== 'personal'))
    .flatMap(({ topics }) =>
      topics.map((topic) => {
        const { title, exercise, criteria, skillId, catalogSkill } = topic;
        // A private material topic carries only a neutral title on the project.
        // Recover the edition used for the reviewed question, never a newer bank entry.
        const archived = skillId === origin.skillId ? origin.originalBasis : undefined;
        const card = archived?.publicCard ?? ('publicCard' in topic ? topic.publicCard : undefined);
        const format =
          (archived?.publicCard && archived.format) ??
          ('format' in topic ? topic.format : undefined);
        const knowledge = card?.knowledge ?? ('knowledge' in topic ? topic.knowledge : undefined);
        const teachingBasis =
          card || format
            ? {
                format,
                knowledge,
                ...(card && {
                  pitfall: card.pitfall,
                  reference: {
                    id: card.id,
                    version: card.version,
                    title: card.sourceTitle,
                    url: card.sourceUrl,
                    sourceVersion: card.sourceVersion,
                  },
                }),
              }
            : undefined;
        return { title, exercise, criteria, skillId, catalogSkill, teachingBasis };
      }),
    );
  const index = topics.findIndex((t) => t.skillId === origin.skillId);
  const topic = topics[index];
  const reinforce =
    source.kind === 'finding' && (topic?.teachingBasis || personal) && origin.feedback;
  const standalone =
    snapshot?.sections &&
    (snapshot.sections.firstSkillId === origin.skillId || (index === 0 && groups[0] === section));
  const sequence =
    source.kind === 'skill' && topic && !personal && !standalone && inputVersion >= 4
      ? await lessonSequence(ctx, projectId, topics, index, previousLessonId)
      : undefined;
  let goal =
    inputVersion >= 3
      ? snapshot?.plan.revisionId
        ? snapshot.plan.roleName
        : project.intakeGoal?.trim()
      : undefined;
  // Remove inline résumé and JD excerpts identified during intake from the learner's request.
  for (const excerpt of [snapshot?.plan.resumeExcerpt, snapshot?.plan.jdExcerpt]) {
    if (goal && excerpt) goal = goal.replaceAll(excerpt, '').trim();
  }
  const route =
    topic && (source.kind === 'skill' || reinforce)
      ? {
          ...topic,
          ...(reinforce && {
            exercise: [reinforce.question, origin.material].filter(Boolean).join('\n'),
            ...(origin.criterion && { criteria: [origin.criterion] }),
          }),
          learningGoal: personal ? topic.exercise : (snapshot?.plan.summary ?? role.name),
          learnerGoal: goal,
          sequence,
          ...(personal && { selectedTopic: project.materialTopics[index] }),
        }
      : undefined;
  let input = prepareLesson(role, cards, origin.skillId, origin.feedback, route);
  if (!input) throw new AppError('not_found');
  // Show only authored knowledge tied to the exact topic, never text from the new draft.
  const teaching = input.materials.teachingBasis;
  const catalogSkill = topic?.catalogSkill ?? origin.skillId;
  const matchingCards = new Set(
    cards.filter((card) => card.skills.includes(catalogSkill)).map((card) => card.id),
  );
  const excerpt = input.retrieval.hits.find(
    (hit) => matchingCards.has(hit.cardId) && hit.text.length <= 2400,
  );
  const note = lessonEvidence(teaching);
  const brief =
    teaching?.knowledge && teaching.reference
      ? lessonBriefSchema.parse({
          title: input.materials.skill,
          text: note ? note.rule + ' ' + note.condition : teaching.knowledge,
          ...(note
            ? { pitfall: note.boundary }
            : teaching.pitfall && { pitfall: teaching.pitfall }),
          reference: {
            title: teaching.reference.title,
            url: teaching.reference.url,
            sourceVersion: teaching.reference.sourceVersion,
          },
        })
      : excerpt
        ? lessonBriefSchema.parse({
            title: excerpt.title,
            text: excerpt.text,
            reference: {
              title: excerpt.sourceTitle,
              url: excerpt.sourceUrl,
              sourceVersion: excerpt.sourceVersion,
            },
          })
        : undefined;
  let publicCandidates = pinnedSources;
  if (inputVersion === 5 && route && !pinnedSources) {
    publicCandidates = await findPublicLessonSources(
      role.roleId,
      input.retrieval.query,
      input.retrieval.skillIds.length ? input.retrieval.hits : [],
      {
        roleName: role.name,
        criteria: input.materials.criteria,
        lockedCardId: teaching?.reference?.id,
      },
    );
    // The tutor establishes the judgment before seeing any candidate passages.
    if (publicCandidates) input = prepareLesson(role, [], origin.skillId, origin.feedback, route)!;
  }
  const original =
    inputVersion === 1 && route
      ? prepareLesson(role, cards, origin.skillId, origin.feedback)
      : input;
  if (!original) throw new AppError('not_found');
  const candidates =
    pinnedMaterials === 'lookup'
      ? source.kind === 'skill'
        ? await materialCandidates(
            ctx,
            projectId,
            [input.materials.skill, input.materials.exercise, ...input.materials.criteria].join(
              ' ',
            ),
          )
        : []
      : pinnedMaterials;
  const privateInputs = candidates.length ? [{ candidates, matcher: '1' }] : [];
  const identifiers = [projectId, source, role.version, role.rubricVersion];
  const digest = (parts: unknown[]) =>
    createHash('sha256').update(JSON.stringify(parts)).digest('hex');
  // Jobs without a source hash authenticate the original generation settings.
  const authorParams = (purpose: 'lesson.plan' | 'lesson.revise' | 'lesson.generate') => {
    const params = generationParams(purpose, 'json_object');
    return inputVersion < 4 ? { ...params, reasoningEffort: 'high' as const } : params;
  };
  // V1 jobs predate route targets. Recompute their enqueue-time signature to authenticate the original inputs.
  // Explicit lessons may finish on their original archived route. Preparations
  // additionally compare these pointers with the live project before publishing.
  const documents = pinnedDocuments ?? {
    resumeId: project.currentResumeId,
    jdId: project.currentJdId,
  };
  const provider = (await readDeepSeekKeySuffix(ctx)) ? 'deepseek' : getEnv().AI_PROVIDER;
  const basis = digest([
    ...identifiers,
    ...(publicCandidates
      ? [
          publicCandidates,
          sourceSelectionPrompt.version,
          generationParams('lesson.select_sources', 'json_object'),
        ]
      : []),
    ...(input.materials.personalGoal ? [personalLessonVersion] : []),
    ...(input.materials.teachingBasis ? [publicLessonVersion] : []),
    ...(inputVersion >= 4 && source.kind === 'skill' ? [documents.resumeId, documents.jdId] : []),
    ...(inputVersion === 1
      ? ['5']
      : [
          ...(inputVersion === 2
            ? ['8', '5', '5', '3']
            : [
                inputVersion < 4 ? '8' : judgmentPrompt.version,
                authorParams('lesson.plan'),
                ...(inputVersion >= 4
                  ? [
                      lessonEvidenceVersion,
                      getEnv().LESSON_AUDIT_SHADOW,
                      ...(getEnv().LESSON_CLAIM_CHECK === 'true'
                        ? [
                            listeningPrompt,
                            challengePrompt,
                            generationParams('lesson.listen', 'json_object'),
                            generationParams('lesson.challenge', 'json_object'),
                          ]
                        : []),
                      ...(getEnv().LESSON_INDEPENDENT_CHECK === 'true'
                        ? [independentPrompt.id, independentPrompt.version]
                        : []),
                      choiceSolutionPrompt.version,
                      generationParams('lesson.solve_choice', 'json_object'),
                      choiceCheckPrompt.version,
                      generationParams('lesson.check_choice', 'json_object'),
                    ]
                  : []),
                transferPrompt.version,
                generationParams('lesson.transfer', 'json_object'),
                inputVersion < 4 ? '31' : lessonPrompt.version,
                inputVersion < 4 ? '31' : lessonAuditPrompt.version,
                inputVersion < 4 ? '31' : lessonTimingAuditPrompt.version,
                inputVersion < 4 ? '27' : lessonRevisionPrompt.version,
                ...(inputVersion >= 4
                  ? [
                      provider,
                      getEnv().DEEPSEEK_MODEL,
                      lessonOpeningAuditPrompt.version,
                      generationParams('lesson.opening', 'json_object'),
                      generationParams('lesson.audit_opening', 'json_object'),
                      lessonOpeningPrompt.version,
                      'revision-scope-v3',
                      lessonPatchPrompt.version,
                      generationParams('lesson.patch', 'json_object'),
                      widgetReviewPrompt.version,
                      lessonWidgetPrompt.version,
                      generationParams('lesson.widget', 'json_object'),
                      composeV2Prompt.interactive.version,
                      composeV2Prompt.drill_card.version,
                      sanityV2Prompt.version,
                      getEnv().LESSON_FORMAT,
                    ]
                  : []),
              ]),
          generationParams('lesson.audit', 'json_object'),
          authorParams('lesson.revise'),
        ]),
    authorParams('lesson.generate'),
    original.materials,
    original.retrieval,
    ...privateInputs,
  ]);
  // Check inputs separately from the policy signature (also used by older queued jobs).
  const sourceHash = digest([
    ...identifiers,
    input.materials,
    input.retrieval,
    ...privateInputs,
    ...(publicCandidates ? [publicCandidates] : []),
  ]);
  return {
    input,
    documents,
    provider,
    basis,
    sourceHash,
    candidates,
    publicCandidates,
    previousLessonId: sequence?.previous?.lesson?.id ?? null,
    brief,
    warmup:
      !brief && source.kind === 'skill' && topic && !personal
        ? { exercise: topic.exercise, criteria: topic.criteria }
        : undefined,
    taskId: origin.taskId,
    roleVersion: role.version,
  };
}

export async function requestLesson(
  ctx: ServiceContext,
  projectId: string,
  source: LessonSource,
  mode: 'open' | 'prepare' | 'public' = 'open',
) {
  if (mode !== 'open' && source.kind !== 'skill') throw new AppError('validation');
  source = lessonSourceSchema.parse(source);
  if (source.kind === 'skill') {
    const project = await readProject(ctx, projectId);
    if (
      project?.intakeSnapshot &&
      !isInternetSnapshot(snapshotSchema.parse(project.intakeSnapshot))
    )
      throw new AppError('internet_role_required');
  }
  if (source.kind === 'skill' && (await personalSkillUnavailable(ctx, projectId, source.skillId)))
    throw new AppError('not_found');
  if (source.kind === 'skill' && (await routeRefreshStatus(ctx, projectId)))
    throw new AppError('conflict');
  if (mode === 'public' && source.kind === 'skill') {
    const approved = await availablePublicLesson(ctx, projectId, source.skillId);
    if (!approved) throw new AppError('conflict');
    const { edition, roleVersion } = approved;
    const basis = createHash('sha256')
      .update(JSON.stringify([projectId, source, roleVersion, edition.digest]))
      .digest('hex');
    return ctx.db.transaction(async (db) => {
      // Only a reviewed, immutable pack may take this path. Never silently switch
      // a public click to a paid generation, or a personal click to this path.
      const child = { ...ctx, db };
      const id = await enqueueJob(child, {
        type: lessonJobType,
        idempotencyKey: basis,
        payload: { projectId, source, roleVersion, basis },
      });
      if (await readLesson(child, projectId, id)) return id;
      await db.insert(lessons).values({
        id,
        ownerId: ctx.ownerId,
        projectId,
        skillId: source.skillId,
        roleConfigVersion: roleVersion,
        source,
        content: { ...edition.content, skillId: source.skillId },
        retrieval: edition.retrieval,
        model: edition.model,
        promptRef: edition.promptRef,
        idempotencyKey: basis,
      });
      await db
        .update(jobs)
        .set({
          status: 'succeeded',
          step: 'saved',
          state: { lessonId: id, publicEdition: edition.digest, auditRef: edition.auditRef },
        })
        .where(and(eq(jobs.id, id), eq(jobs.ownerId, ctx.ownerId)));
      return id;
    });
  }
  const {
    basis,
    documents,
    sourceHash,
    previousLessonId,
    candidates,
    publicCandidates,
    roleVersion,
    brief,
    warmup,
  } = await resolveLesson(ctx, projectId, source);
  return ctx.db.transaction(async (db) => {
    const child = { ...ctx, db };
    // Serialize enqueue and promotion only, never hold a lock during model work.
    await db.select({ id: users.id }).from(users).where(eq(users.id, ctx.ownerId)).for('update');
    const [same] = await db
      .select({ id: jobs.id, type: jobs.type, status: jobs.status })
      .from(jobs)
      .where(
        and(
          eq(jobs.ownerId, ctx.ownerId),
          inArray(jobs.type, [lessonJobType, lessonPrepJobType]),
          eq(jobs.idempotencyKey, ctx.ownerId + '/' + basis),
        ),
      )
      .for('update');
    if (same && same.status !== 'failed' && same.status !== 'cancelled') {
      if (mode === 'open' && same.type === lessonPrepJobType && same.status === 'queued') {
        await db
          .update(jobs)
          .set({ type: lessonJobType })
          .where(and(eq(jobs.ownerId, ctx.ownerId), eq(jobs.id, same.id)));
      }
      return same.id;
    }
    const type = mode === 'prepare' ? lessonPrepJobType : lessonJobType;
    if (mode === 'prepare') {
      const [active] = await db
        .select({ id: jobs.id })
        .from(jobs)
        .where(
          and(
            eq(jobs.ownerId, ctx.ownerId),
            eq(jobs.type, lessonPrepJobType),
            inArray(jobs.status, ['queued', 'running']),
          ),
        )
        .limit(1);
      if (active) throw new AppError('conflict');
    }
    if (same) {
      await db
        .update(jobs)
        .set({ type })
        .where(and(eq(jobs.ownerId, ctx.ownerId), eq(jobs.id, same.id)));
      await retryFailedJob(child, type, same.id);
      return same.id;
    }
    return enqueueJob(child, {
      type,
      idempotencyKey: basis,
      payload: {
        projectId,
        source,
        roleVersion,
        basis,
        ...(publicCandidates ? { version: 5, publicCandidates } : { version: 4 }),
        sourceHash,
        ...(source.kind === 'skill' && { documents }),
        // A standalone opening needs an exact, already published teaching source.
        // Without one, write the whole example together so its assumptions stay in scope.
        ...(brief && { staged: true }),
        previousLessonId,
        ...(brief && { brief }),
        ...(warmup && { warmup }),
        ...(candidates.length && { materialCandidates: candidates }),
      },
      maxAttempts: 2,
    });
  });
}

export async function lessonPreparation(ctx: ServiceContext, projectId: string, skillId: string) {
  const [job] = await ctx.db
    .select({ id: jobs.id })
    .from(jobs)
    .where(
      and(
        eq(jobs.ownerId, ctx.ownerId),
        eq(jobs.type, lessonPrepJobType),
        sql`${jobs.payload}->>'projectId' = ${projectId}`,
        sql`${jobs.payload}->'source'->>'skillId' = ${skillId}`,
        inArray(jobs.status, ['queued', 'running']),
      ),
    )
    .limit(1);
  return job?.id;
}
export async function preparationStatus(ctx: ServiceContext, projectId: string, id: string) {
  const [job] = await ctx.db
    .select({ status: jobs.status, type: jobs.type })
    .from(jobs)
    .where(
      and(
        eq(jobs.id, id),
        eq(jobs.ownerId, ctx.ownerId),
        inArray(jobs.type, [lessonPrepJobType, lessonJobType]),
        sql`${jobs.payload}->>'projectId' = ${projectId}`,
      ),
    );
  if (!job) throw new AppError('not_found');
  return {
    status: job.status,
    cancellable: job.type === lessonPrepJobType && ['queued', 'running'].includes(job.status),
  };
}
export async function cancelLessonPreparation(ctx: ServiceContext, projectId: string, id: string) {
  const [cancelled] = await ctx.db
    .update(jobs)
    .set({ status: 'cancelled', lockedBy: null, heartbeatAt: null, claimToken: null })
    .where(
      and(
        eq(jobs.id, id),
        eq(jobs.ownerId, ctx.ownerId),
        eq(jobs.type, lessonPrepJobType),
        sql`${jobs.payload}->>'projectId' = ${projectId}`,
        inArray(jobs.status, ['queued', 'running']),
      ),
    )
    .returning({ id: jobs.id });
  return !!cancelled;
}
export async function readLesson(ctx: ServiceContext, projectId: string, id: string) {
  if (!(await readProject(ctx, projectId))) return null;
  const [row] = await ctx.db
    .select()
    .from(lessons)
    .where(
      and(eq(lessons.ownerId, ctx.ownerId), eq(lessons.projectId, projectId), eq(lessons.id, id)),
    );
  return row
    ? {
        ...row,
        content: lessonSchema.parse(row.content),
        retrieval: lessonRetrievalSnapshotSchema.parse(row.retrieval),
      }
    : null;
}

export function remediationLessonIds(ctx: ServiceContext, projectId: string) {
  return ctx.db
    .select({ id: lessons.id })
    .from(lessons)
    .where(
      and(
        eq(lessons.ownerId, ctx.ownerId),
        eq(lessons.projectId, projectId),
        isNotNull(lessons.learningTaskId),
      ),
    );
}
