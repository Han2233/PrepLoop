import { independentPrompt } from '../agents/tutor/independent';
import { listeningPrompt, challengePrompt, lessonDigest } from '../agents/tutor/claims';
import { lessonEvidenceVersion } from '../agents/tutor/lesson-evidence';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { lessonSchema } from '../../lib/lesson';
import { classifyRoleArchetype } from '../../lib/role-archetype';
import {
  matchCoreLesson,
  type CoreLessonEntry,
  type MatchCoreLessonInput,
} from '../content/core-lessons';
import { getEnv } from '../env';
import { generationConfig } from '../ai/config';
import { publicCards, type PublicCard } from '../domain/public-bank';
import { runLesson } from '../pipelines/lesson';
import { publicLessonSourcesSchema } from '../retrieval/retrieval-snapshot';
import { findPublicLessonSources, searchKnowledgeCards } from '../retrieval/search-knowledge-cards';
import {
  choiceCheckPrompt,
  choiceSolutionPrompt,
  judgmentPrompt,
  transferPrompt,
} from '../agents/tutor/judgment';
import {
  lessonPrompt,
  lessonAuditPrompt,
  lessonTimingAuditPrompt,
  lessonRevisionPrompt,
  publicLessonVersion,
} from '../agents/tutor/prompts';
import { sourceSelectionPrompt } from '../agents/tutor/select-sources';
import { lessonPatchPrompt } from '../agents/tutor/local-revision';
import { lessonWidgetPrompt } from '../agents/tutor/widget';
import { widgetReviewPrompt } from '../agents/tutor/widget-review';
import { readProject } from '../db/repositories/projects';
import { projectCurriculum, snapshotSchema } from './project-role';
import type { ServiceContext } from './context';

export function editionHash(bytes: string) {
  return createHash('sha256').update(bytes).digest('hex');
}

export function exactFoundation(topic: {
  publicCard?: PublicCard;
  title: string;
  exercise: string;
  criteria: string[];
  format?: string;
  catalogSkill: string | null;
}) {
  const card = publicCards.find((c) => c.id === topic.publicCard?.id);
  if (
    card &&
    isDeepStrictEqual(topic.publicCard, card) &&
    topic.format === 'foundation' &&
    topic.catalogSkill === null &&
    topic.title === card.title &&
    topic.exercise === card.foundation &&
    isDeepStrictEqual(topic.criteria, card.criteria)
  )
    return card;
}

// This is intentionally a separate entry point. A publisher can supply a bank ID,
// never a user's course, goal, passages, history, or submitted exercise.
export async function publicCourseSpec(id: string) {
  const card = publicCards.find((c) => c.id === id);
  if (!card) throw new Error('Unknown public card');
  const query = [card.title, card.foundation, ...card.criteria].join('\n');
  const materials = {
    role: '互联网岗位通用基础',
    skill: card.title,
    exercise: card.foundation,
    criteria: card.criteria,
    requirements: [],
    questionReferences: [],
    teachingBasis: {
      format: 'foundation' as const,
      knowledge: card.knowledge,
      pitfall: card.pitfall,
      reference: {
        id: card.id,
        version: card.version,
        title: card.sourceTitle,
        url: card.sourceUrl,
        sourceVersion: card.sourceVersion,
      },
    },
    feedback: null,
    passages: [],
  };
  const input = {
    skillId: 'open.' + id,
    materials,
    retrieval: searchKnowledgeCards('open', [], { query, skillIds: [] }),
  };
  const sources = await findPublicLessonSources('open', query, [], {
    roleName: materials.role,
    criteria: card.criteria,
    lockedCardId: id,
  });
  if (!sources) throw new Error('Missing public source catalog');
  const verified = getEnv().LESSON_CLAIM_CHECK === 'true';
  const independent = getEnv().LESSON_INDEPENDENT_CHECK === 'true';
  const shadow = getEnv().LESSON_AUDIT_SHADOW;
  const policy = [
    shadow,
    ...(independent ? [independentPrompt] : []),
    lessonEvidenceVersion,
    ...(verified ? [listeningPrompt, challengePrompt] : []),
    publicLessonVersion,
    ...[
      lessonPrompt,
      lessonAuditPrompt,
      lessonTimingAuditPrompt,
      lessonRevisionPrompt,
      sourceSelectionPrompt,
      lessonPatchPrompt,
      lessonWidgetPrompt,
      widgetReviewPrompt,
      choiceCheckPrompt,
      choiceSolutionPrompt,
      judgmentPrompt,
      transferPrompt,
    ].map((p) => [p.id, p.version]),
    Object.entries(generationConfig).filter(([purpose]) => purpose.startsWith('lesson.')),
    getEnv().DEEPSEEK_MODEL,
  ];
  const key = editionHash(JSON.stringify(['foundation-v1', card, input, sources, policy]));
  return { key, input, sources, verified, independent, shadow };
}
type Spec = Awaited<ReturnType<typeof publicCourseSpec>>;
function currentPolicy(spec: Spec) {
  return (
    spec.shadow === getEnv().LESSON_AUDIT_SHADOW &&
    spec.independent === (getEnv().LESSON_INDEPENDENT_CHECK === 'true') &&
    spec.verified === (getEnv().LESSON_CLAIM_CHECK === 'true')
  );
}
const editionSchema = z.strictObject({
  verification: z
    .strictObject({
      steps: z.int().positive(),
      listenerRef: z.string().min(1),
      challengeRef: z.string().min(1),
      digest: z.string().regex(/^[0-9a-f]{64}$/),
    })
    .optional(),
  key: z.string().length(64),
  content: lessonSchema,
  retrieval: publicLessonSourcesSchema,
  model: z.string().min(1),
  promptRef: z.string().min(1),
  auditRef: z.string().min(1),
  calls: z.int().positive(),
  costUsd: z.number().nonnegative().nullable(),
});

// This function is only called by the offline publishing tool and its tests.
export async function buildPublicEdition(
  spec: Spec,
  signal: AbortSignal,
  progress?: (stats: {
    purpose: string;
    status: string;
    elapsedMs: number;
    error: string | null;
    costUsd: number | null;
    calls: number;
  }) => void,
) {
  if (!currentPolicy(spec)) throw new Error('Public lesson policy changed');
  let started = 0;
  let calls = 0,
    costUsd: number | null = 0;
  const result = await runLesson(
    spec.input,
    {
      evalRunId: randomUUID(),
      recordCall: (row) => {
        calls++;
        costUsd = costUsd === null || row.costUsd === null ? null : costUsd + row.costUsd;
        progress?.({
          purpose: row.purpose,
          status: row.status,
          elapsedMs: row.latencyMs,
          error: row.errorCode,
          costUsd,
          calls,
        });
      },
      beforeCall: async () => {
        if (++started > 20) throw new Error('Public draft exceeded its call budget');
      },
    },
    signal,
    undefined,
    undefined,
    undefined,
    [],
    spec.sources,
    true,
    false,
    spec.independent,
    spec.verified,
    spec.shadow,
  );
  const proof = result.finalAudit.proof;
  const receipt = proof && {
    steps: proof.checks.length,
    listenerRef: proof.listening.call.promptRef,
    challengeRef: proof.call.promptRef,
  };
  if (
    spec.verified &&
    (!proof || proof.problems.length || proof.checks.length !== result.content.steps.length)
  )
    throw new Error('A public edition requires an undisputed verification of every step');
  return editionSchema.parse({
    ...(receipt && {
      verification: {
        ...receipt,
        digest: lessonDigest([spec.key, result.content, result.retrieval, receipt]),
      },
    }),
    key: spec.key,
    content: result.content,
    retrieval: result.retrieval,
    model: result.call.responseModel ?? result.call.requestedModel,
    promptRef: result.call.promptRef,
    auditRef: result.finalAudit.call.promptRef,
    calls,
    costUsd,
  });
}

export function verifyEdition(spec: Spec, bytes: string, approved: string) {
  if (!/^[a-f0-9]{64}$/.test(approved) || editionHash(bytes) !== approved) return null;
  try {
    const edition = editionSchema.parse(JSON.parse(bytes));
    const { content, retrieval, key, verification } = edition;
    if (!currentPolicy(spec) || spec.verified !== Boolean(verification)) return null;
    if (verification) {
      const { digest, ...receipt } = verification;
      if (
        receipt.steps !== content.steps.length ||
        digest !== lessonDigest([key, content, retrieval, receipt])
      )
        return null;
    }
    const { exercise, criteria, teachingBasis } = spec.input.materials;
    if (
      key !== spec.key ||
      content.skillId !== spec.input.skillId ||
      content.personalReferences ||
      content.selectedTopic ||
      content.previousLesson ||
      !isDeepStrictEqual(content.target, { exercise, criteria }) ||
      !isDeepStrictEqual(content.teachingBasis, teachingBasis)
    )
      return null;
    const hits = retrieval.hits.map((h) =>
      spec.sources.hits.find((candidate) => candidate.passageId === h.passageId),
    );
    if (!isDeepStrictEqual(retrieval, { ...spec.sources, hits })) return null;
    const ids = [...new Set(content.steps.flatMap((s) => s.sourcePassageIds))];
    if (
      !isDeepStrictEqual(content.sourcePassageIds, ids) ||
      ids.some((id) => !hits.some((hit) => hit?.passageId === id))
    )
      return null;
    return { ...edition, digest: approved };
  } catch {
    return null;
  }
}

export function editionPath(key: string) {
  return join(getEnv().STORAGE_DIR, 'public-lessons', key + '.json');
}

function coreEntryToEdition(entry: CoreLessonEntry) {
  const payload = JSON.stringify(['core-lesson-v2', entry.slug, entry.lesson]);
  const digest = editionHash(payload);
  return {
    key: digest,
    digest,
    content: entry.lesson,
    retrieval: publicLessonSourcesSchema.parse({
      method: 'lesson-bm25-v2',
      roleId: 'open',
      sourceRoleIds: [],
      query: entry.lesson.title,
      skillIds: [entry.lesson.skillId],
      limit: 0,
      hits: [],
    }),
    model: 'core-curated-v2',
    promptRef: `core-lesson/${entry.slug}@v2`,
    auditRef: 'core-lesson/human-curated',
    calls: 0,
    costUsd: 0,
  };
}

/**
 * Instant 0s lookup against the curated v2 core lessons pack (`content/core-lessons/`).
 */
export async function lookupCorePublicLesson(input: MatchCoreLessonInput) {
  const entry = await matchCoreLesson(input);
  return entry ? { entry, edition: coreEntryToEdition(entry) } : null;
}

export async function availablePublicLesson(
  ctx: ServiceContext,
  projectId: string,
  skillId: string,
) {
  const project = await readProject(ctx, projectId);
  if (!project?.intakeSnapshot) return null;
  const { plan, bank } = snapshotSchema.parse(project.intakeSnapshot);
  const curriculum = projectCurriculum(plan, bank, project.id, project.materialTopics);
  const topic = curriculum.areas.flatMap((g) => g.topics).find((t) => t.skillId === skillId);
  if (!topic) return null;

  const approved = getEnv()
    .PUBLIC_LESSON_DIGESTS.split(',')
    .map((s) => s.trim())
    .filter((s) => /^[a-f0-9]{64}$/.test(s));
  const card = exactFoundation(topic);
  if (approved.length && card) {
    try {
      const spec = await publicCourseSpec(card.id);
      const body = await readFile(editionPath(spec.key), 'utf8');
      const digest = editionHash(body);
      if (approved.includes(digest)) {
        const edition = verifyEdition(spec, body, digest);
        if (edition && edition.model !== 'fake') {
          return { edition, roleVersion: curriculum.role.version };
        }
      }
    } catch {
      // Fall through to curated core lesson lookup.
    }
  }

  const core = await lookupCorePublicLesson({
    topic: topic.title,
    skillId: topic.publicCard?.id ?? skillId,
    roleArchetype: classifyRoleArchetype({
      roleId: project.roleId,
      title: curriculum.role.name,
    }),
  });
  return core ? { edition: core.edition, roleVersion: curriculum.role.version } : null;
}
