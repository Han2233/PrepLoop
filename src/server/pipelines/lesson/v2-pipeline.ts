import { z } from 'zod';
import { checkV2DiagramCoherence } from '../../../lib/interactive-lesson';
import { lessonSchema, type LessonTeachingBasis } from '../../../lib/lesson';
import { classifyRoleArchetype, type RoleArchetype } from '../../../lib/role-archetype';
import type { MaterialHint } from '../../../lib/personal-materials';
import type { generateStructured } from '../../ai';
import type { CallContext } from '../../ai/call-record';
import { isCredentialFailure, ModelCallError } from '../../ai/types';
import { getEnv } from '../../env';
import type { LessonRetrievalSnapshot } from '../../retrieval/retrieval-snapshot';
import {
  applySanityPatches,
  composeV2Lesson,
  lessonV2MetaSchema,
  sanityCheckV2Lesson,
  v2DiagramSchema,
  type ComposeV2Input,
  type ComposedV2Output,
  type LessonV2Format,
  type LessonV2Meta,
  type SanityCheckOutput,
} from '../../agents/tutor/compose-v2';
import type { prepareLesson } from './index';

export const defaultSanityTimeoutMs = 35_000;

export const v2LessonStepSchema = z.object({
  id: z.string().trim().min(1),
  title: z.string().trim().min(1).max(100),
  body: z.string().trim().min(1).max(2400),
  narration: z.string().trim().min(1).max(1000),
  sourcePassageIds: z.array(z.string().trim().min(1)),
  diagram: v2DiagramSchema.optional(),
});
export type V2LessonStep = z.infer<typeof v2LessonStepSchema>;

export const v2LessonContentSchema = z.object({
  skillId: z.string().trim().min(1),
  title: z.string().trim().min(1).max(100),
  objectives: z.array(z.string().trim().min(1).max(480)).min(1).max(4),
  steps: z.array(v2LessonStepSchema).min(1).max(6),
  practice: z.array(z.never()).max(0),
  sourcePassageIds: z.array(z.string().trim().min(1)),
  target: z
    .object({
      exercise: z.string().trim().min(1),
      criteria: z.array(z.string().trim().min(1)).min(1),
    })
    .optional(),
  teachingBasis: z.custom<LessonTeachingBasis>().optional(),
  selectedTopic: z.custom<MaterialHint>().optional(),
  previousLesson: z.object({ id: z.uuid(), title: z.string().trim().min(1) }).optional(),
  v2: lessonV2MetaSchema,
});
export type V2LessonContent = z.infer<typeof v2LessonContentSchema>;

export interface RunV2LessonOptions {
  format?: LessonV2Format;
  roleArchetype?: RoleArchetype;
  resumeExcerpt?: string;
  sanityTimeoutMs?: number;
  signal?: AbortSignal;
  generate?: typeof generateStructured;
  checkpoint?: (
    step: 'generating' | 'auditing' | 'publishing',
    state: Record<string, unknown>,
  ) => Promise<void>;
}

export type SanityOutcome = 'skipped' | 'pass' | 'patched' | 'fallback';

export interface RunV2LessonResult {
  content: V2LessonContent;
  retrieval: LessonRetrievalSnapshot;
  roleArchetype: RoleArchetype;
  format: LessonV2Format;
  sanityOutcome: SanityOutcome;
  call: {
    promptRef: string;
    requestedModel: string;
    responseModel: string | null;
    invocationId: string;
    attempt: number;
    latencyMs: number;
  };
  sanityCall?: {
    promptRef: string;
    requestedModel: string;
    responseModel: string | null;
    invocationId: string;
    attempt: number;
    latencyMs: number;
  };
}

function mapSourcePassageIds(
  sourceNumbers: readonly number[],
  retrieval: LessonRetrievalSnapshot,
): string[] {
  const ids = new Set<string>();
  for (const num of sourceNumbers) {
    const hit = retrieval.hits[num - 1];
    if (hit) ids.add(hit.passageId);
  }
  return [...ids];
}

function assembleV2Content(
  input: NonNullable<ReturnType<typeof prepareLesson>>,
  draft: ComposedV2Output,
  format: LessonV2Format,
): V2LessonContent {
  const allPassageIds = new Set<string>();
  const steps: V2LessonStep[] = draft.steps.map((step, index) => {
    const passageIds = mapSourcePassageIds(step.sourceNumbers, input.retrieval);
    for (const id of passageIds) allPassageIds.add(id);
    return {
      id: `step-${index + 1}`,
      title: step.title,
      body: step.body,
      narration: step.narration,
      sourcePassageIds: passageIds,
      ...('diagram' in step && step.diagram ? { diagram: step.diagram } : {}),
    };
  });

  const v2: LessonV2Meta = {
    version: 2,
    format,
    pitch60s: draft.pitch60s,
    interviewTraps: draft.interviewTraps,
    speakBackDrill: draft.speakBackDrill,
  };

  const previous = input.materials.sequence?.previous;

  return v2LessonContentSchema.parse({
    skillId: input.skillId,
    title: draft.title,
    objectives: draft.objectives,
    steps,
    practice: [],
    sourcePassageIds: [...allPassageIds],
    ...(input.materials.exercise &&
      input.materials.criteria.length > 0 && {
        target: {
          exercise: input.materials.exercise,
          criteria: input.materials.criteria,
        },
      }),
    ...(input.materials.teachingBasis && { teachingBasis: input.materials.teachingBasis }),
    ...(input.selectedTopic && { selectedTopic: input.selectedTopic }),
    ...(previous?.lesson && {
      previousLesson: { id: previous.lesson.id, title: previous.title },
    }),
    v2,
  });
}

function isFatalSanityError(error: unknown, parentSignal?: AbortSignal): boolean {
  if (parentSignal?.aborted) return true;
  if (error instanceof ModelCallError) {
    if (isCredentialFailure(error) || error.code === 'lesson_provider_changed') return true;
  }
  return false;
}

export async function runV2LessonPipeline(
  input: NonNullable<ReturnType<typeof prepareLesson>>,
  ctx: CallContext,
  options: RunV2LessonOptions = {},
): Promise<RunV2LessonResult> {
  const format = options.format ?? getEnv().LESSON_FORMAT;
  const roleArchetype =
    options.roleArchetype ??
    classifyRoleArchetype({
      roleId: input.retrieval.roleId,
      title: input.materials.role,
      goal: input.materials.learnerGoal ?? input.materials.learningGoal,
    });
  const sanityTimeoutMs = options.sanityTimeoutMs ?? defaultSanityTimeoutMs;
  const { signal, generate, checkpoint } = options;

  const composeInput: ComposeV2Input = {
    topic: input.materials.skill,
    roleArchetype,
    format,
    roleName: input.materials.role,
    ...(input.materials.exercise && { exercise: input.materials.exercise }),
    ...(input.materials.criteria.length > 0 && { criteria: input.materials.criteria }),
    passages: input.materials.passages,
    ...(input.materials.feedback && { feedback: input.materials.feedback }),
    ...(options.resumeExcerpt && { resumeExcerpt: options.resumeExcerpt }),
  };

  await checkpoint?.('generating', {
    pipeline: 'v2',
    format,
    roleArchetype,
  });

  const composed = await composeV2Lesson(composeInput, ctx, signal, generate);
  signal?.throwIfAborted();

  let finalDraft: ComposedV2Output = composed.output;
  let sanityOutcome: SanityOutcome = 'skipped';
  let sanityCall: RunV2LessonResult['sanityCall'];

  const diagramIssues = composed.output.steps.flatMap((step) => {
    if (!('diagram' in step) || !step.diagram) return [];
    const parsed = v2DiagramSchema.safeParse(step.diagram);
    if (!parsed.success) return [];
    if (
      parsed.data.kind === 'budget_sim' ||
      parsed.data.kind === 'interleaving' ||
      parsed.data.kind === 'pipeline_probe'
    ) {
      return checkV2DiagramCoherence(parsed.data);
    }
    return [];
  });

  if (format === 'interactive') {
    await checkpoint?.('auditing', {
      pipeline: 'v2',
      format,
      roleArchetype,
      composeInvocationId: composed.invocationId,
      ...(diagramIssues.length > 0 && { diagramIssues }),
    });

    const sanityTimeout = AbortSignal.timeout(sanityTimeoutMs);
    const sanitySignal = signal ? AbortSignal.any([signal, sanityTimeout]) : sanityTimeout;

    try {
      const checked = await sanityCheckV2Lesson(
        composeInput,
        composed.output,
        ctx,
        sanitySignal,
        generate,
        diagramIssues,
      );
      const verdict: SanityCheckOutput = checked.output;
      if (verdict.verdict === 'patched' && verdict.patches) {
        finalDraft = applySanityPatches(composed.output, verdict);
        sanityOutcome = 'patched';
      } else {
        sanityOutcome = 'pass';
      }
      sanityCall = {
        promptRef: checked.promptRef,
        requestedModel: checked.requestedModel,
        responseModel: checked.responseModel,
        invocationId: checked.invocationId,
        attempt: checked.attempt,
        latencyMs: checked.latencyMs,
      };
    } catch (error) {
      if (isFatalSanityError(error, signal)) throw error;
      // Graceful fallback: publish Call 1 directly when Call 2 throws or exceeds 15s.
      sanityOutcome = 'fallback';
    }
  }

  signal?.throwIfAborted();
  const content = assembleV2Content(input, finalDraft, format);
  // Assert compatibility with the read-back lessonSchema before persistence so stored
  // v2 lessons can never throw ZodError in `readLesson()`.
  lessonSchema.parse(content);

  await checkpoint?.('publishing', {
    pipeline: 'v2',
    format,
    roleArchetype,
    sanityOutcome,
  });

  return {
    content,
    retrieval: input.retrieval,
    roleArchetype,
    format,
    sanityOutcome,
    call: {
      promptRef: composed.promptRef,
      requestedModel: composed.requestedModel,
      responseModel: composed.responseModel,
      invocationId: composed.invocationId,
      attempt: composed.attempt,
      latencyMs: composed.latencyMs,
    },
    ...(sanityCall && { sanityCall }),
  };
}
