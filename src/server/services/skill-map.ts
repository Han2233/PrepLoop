import { projectPlanVersion } from '../../lib/config-version';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { routeAnswerIds } from '../db/repositories/interview-practice';
import { completedRetakes } from '../db/repositories/retakes';
import { comparisonPath } from '../../lib/answer-comparison';
import { lessonPath } from '../../lib/lesson';
import { documentLabels } from '../../lib/project-documents';
import { projectHeading } from '../../lib/project-heading';
import { reviewPath } from '../../lib/review-detail';
import type { AnswerEvidence, SkillObservationKind } from '../../lib/review-status';
import {
  inactivePersonalSkills,
  projectCurriculum,
  projectRoute,
  roleForProject,
  snapshotSchema,
} from './project-role';
import { readDocument } from '../db/repositories/project-documents';
import { readProject } from '../db/repositories/projects';
import { readSkillObservations } from '../db/repositories/skill-observations';
import { findings, interviews, qaItems, reviews } from '../db/schema';
import {
  skillStateBasis,
  demonstratedAnswer,
  isVerifiedGap,
  reviewedRetakeAnswer,
} from '../domain/skill-status';
import { dutyProgress } from '../domain/duty-progress';
import type { ServiceContext } from './context';
import { readLesson } from './lessons';
import { projectRoles } from './projects';
import { reviewDetail } from './review-detail';

type Observation = Awaited<ReturnType<typeof readSkillObservations>>[number];
const sourceNames: Record<SkillObservationKind, string> = {
  resume_claim: '简历',
  jd_requirement: '岗位描述',
  finding: '复盘反馈',
  answer_evidence: '面试回答',
  lesson_completed: '短课完成记录',
  retake_reviewed: '复测回答',
};
type SourceLink = { href: string; label: string };

async function reviewSource(
  ctx: ServiceContext,
  projectId: string,
  row: Observation,
  span: AnswerEvidence,
): Promise<SourceLink | null> {
  if (row.kind !== 'retake_reviewed') {
    // Positive observations point to an utterance; resolve its verified finding in this revision.
    const match =
      row.kind === 'finding'
        ? eq(findings.id, row.sourceId)
        : sql`${findings.finding} @> ${JSON.stringify({ skillId: row.skillId, issueType: null, claim: row.summary, evidence: [span] })}::jsonb`;
    const [record] = await ctx.db
      .select({ reviewId: reviews.id, findingId: findings.id })
      .from(findings)
      .innerJoin(reviews, and(eq(reviews.id, findings.reviewId), eq(reviews.ownerId, ctx.ownerId)))
      .where(
        and(
          eq(findings.ownerId, ctx.ownerId),
          eq(reviews.projectId, projectId),
          eq(reviews.revisionId, span.revisionId),
          eq(reviews.status, 'completed'),
          eq(findings.stage, 'verified'),
          inArray(findings.verdict, ['keep', 'revise']),
          match,
        ),
      )
      .orderBy(asc(reviews.completedAt), findings.id)
      .limit(1);
    if (!record) return null;
    const reportId = record.reviewId;
    const report = await reviewDetail(ctx, projectId, reportId);
    const finding = report?.questions
      .flatMap((q) => q.findings)
      .find((f) => f.id === record.findingId);
    const index =
      finding?.evidence.findIndex(
        (e) =>
          e.utteranceId === span.utteranceId &&
          e.revisionId === span.revisionId &&
          e.charStart === span.charStart &&
          e.charEnd === span.charEnd &&
          e.quote === span.quote,
      ) ?? -1;
    if (index < 0) return null;
    return {
      href: reviewPath(projectId, reportId) + '#f-' + record.findingId + (index ? '/' + index : ''),
      label: '查看复盘原话',
    };
  }
  const question = await retakeEvidenceQuestion(ctx, projectId, row, span);
  return question
    ? { href: reviewPath(projectId, row.sourceId) + '#q-' + question.id, label: '查看复测问答' }
    : null;
}

async function retakeEvidenceQuestion(
  ctx: ServiceContext,
  projectId: string,
  row: Observation,
  span: AnswerEvidence,
) {
  const report = await reviewDetail(ctx, projectId, row.sourceId);
  if (report?.revisionId !== span.revisionId) return null;
  const speech = report.speech.find((s) => s.id === span.utteranceId && s.role === 'candidate');
  if (speech?.text.slice(span.charStart, span.charEnd) !== span.quote) return null;
  return report.questions.find((q) => q.answerIds.includes(span.utteranceId)) ?? null;
}

async function sourceLink(
  ctx: ServiceContext,
  projectId: string,
  row: Observation,
): Promise<SourceLink | null> {
  if (row.kind === 'lesson_completed') {
    const course = await readLesson(ctx, projectId, row.sourceId);
    return course?.skillId === row.skillId
      ? {
          href: lessonPath(projectId, course.id) + '?step=practice#practice',
          label: '查看短课与练习',
        }
      : null;
  }
  if (row.kind === 'resume_claim' || row.kind === 'jd_requirement') {
    const kind = row.kind === 'resume_claim' ? 'resume' : 'job_description';
    const doc = await readDocument(ctx, projectId, kind, row.sourceId);
    if (!doc) return null;
    const query = new URLSearchParams({ version: row.sourceId });
    const start = doc.text.indexOf(row.summary);
    const precise =
      row.summary.length > 0 && start >= 0 && start === doc.text.lastIndexOf(row.summary);
    if (precise) {
      query.set('start', String(start));
      query.set('end', String(start + row.summary.length));
    }
    return {
      href:
        '/projects/' +
        projectId +
        '/documents/' +
        kind +
        '?' +
        query +
        (precise ? '#source-excerpt' : ''),
      label: '查看' + documentLabels[kind] + ' V' + doc.versionNo,
    };
  }
  return row.answerEvidence ? reviewSource(ctx, projectId, row, row.answerEvidence) : null;
}

/**
 * Each skill's status and the record behind it, for the route on the project page (O1-22).
 * Statuses come from verified observations only, as on the skill map.
 */
export async function skillStates(ctx: ServiceContext, projectId: string, skillIds: string[]) {
  const observations = await readSkillObservations(ctx, projectId, skillIds);
  return new Map(
    skillIds.map((id) => {
      const { progress, basis } = skillStateBasis(observations.filter((o) => o.skillId === id));
      return [
        id,
        {
          status: progress.status,
          source: basis
            ? { kind: basis.kind, name: sourceNames[basis.kind], at: basis.createdAt }
            : null,
        },
      ] as const;
    }),
  );
}

type Snapshot = ReturnType<typeof snapshotSchema.parse>;

export async function coreDutyProgress(
  ctx: ServiceContext,
  projectId: string,
  snapshot: Snapshot,
  observations?: Observation[],
) {
  if (!snapshot.sections) return null;
  const core = snapshot.sections.items
    .filter((item) => item.priority === 'core')
    .flatMap((item) => item.duties);
  if (!core.length) return null;
  const topics = projectCurriculum(snapshot.plan, snapshot.bank, projectId).areas.flatMap(
    ({ topics }) =>
      topics.flatMap(({ duty, skillId, catalogSkill }) =>
        duty ? [{ duty, skillId, catalogSkill }] : [],
      ),
  );
  const ids = topics.map(({ skillId }) => skillId);
  if (!ids.length) return dutyProgress(core, []);
  const version = projectPlanVersion(snapshot.plan.revisionId ?? projectId);
  const catalogIds = new Set(
    topics.filter((topic) => topic.catalogSkill).map(({ skillId }) => skillId),
  );
  const [evidence, sessions, assisted, currentEvidence] = await Promise.all([
    observations ?? readSkillObservations(ctx, projectId, ids),
    ctx.db
      .select({
        version: sql<string>`${interviews.state}->>'roleVersion'`,
        skillIds: sql<string[]>`array(
          select distinct skill.value
          from jsonb_array_elements(${interviews.state}->'turns') as question(value)
          cross join lateral jsonb_array_elements_text(
            ${interviews.state}->'plan'->((question.value->>'mainIndex')::int)->'skillIds'
          ) as skill(value)
          where nullif(btrim(question.value->>'answer'), '') is not null
            and not question.value ? 'hintLevel'
            and not question.value ? 'recovery'
            and not coalesce(
              (${interviews.state}->'turns'->((question.value->>'parentSeq')::int - 1)) ? 'recovery',
              false
            )
        )`,
      })
      .from(interviews)
      .where(
        and(
          eq(interviews.ownerId, ctx.ownerId),
          eq(interviews.projectId, projectId),
          eq(interviews.source, 'mock'),
        ),
      ),
    ctx.db
      .select({ ids: qaItems.answerUtteranceIds })
      .from(qaItems)
      .innerJoin(
        interviews,
        and(eq(interviews.id, qaItems.interviewId), eq(interviews.ownerId, ctx.ownerId)),
      )
      .where(
        and(
          eq(qaItems.ownerId, ctx.ownerId),
          eq(interviews.projectId, projectId),
          eq(interviews.source, 'mock'),
          sql`(${interviews.state}->'turns'->(${qaItems.seq} - 1)) ? 'hintLevel'`,
        ),
      ),
    catalogIds.size ? routeAnswerIds(ctx, projectId, version) : new Set<string>(),
  ]);
  // Catalog ids can be assigned to a different practice after a document refresh.
  const answered = new Set(
    sessions.flatMap(({ skillIds, version: sessionVersion }) =>
      skillIds.filter((skillId) => !catalogIds.has(skillId) || sessionVersion === version),
    ),
  );
  const assistedUtterances = new Set(assisted.flatMap(({ ids }) => ids));
  return dutyProgress(
    core,
    topics.map(({ duty, skillId, catalogSkill }) => {
      const history = evidence.filter(
        (o) =>
          o.skillId === skillId &&
          !assistedUtterances.has(o.answerEvidence?.utteranceId ?? '') &&
          (!catalogSkill || currentEvidence.has(o.answerEvidence?.utteranceId ?? '')),
      );
      const positive = history.findLast((o) => demonstratedAnswer(o));
      const gap = history.findLast(isVerifiedGap);
      const verified = !!positive && (!gap || positive.createdAt > gap.createdAt);
      return {
        duty,
        independent: answered.has(skillId) || verified || !!gap,
        verified,
      };
    }),
  );
}

export async function skillFollowUp(
  ctx: ServiceContext,
  projectId: string,
  skillId: string,
): Promise<{ kind: 'compare' | 'review'; href: string } | null> {
  const observations = await readSkillObservations(ctx, projectId, [skillId]);
  const { progress, basis } = skillStateBasis(observations);
  if (progress.status === 'reassessed' && basis?.answerEvidence) {
    const question = await retakeEvidenceQuestion(ctx, projectId, basis, basis.answerEvidence);
    if (!question) return null;
    const [pair] = await completedRetakes(ctx, projectId, {
      qaItemId: question.id,
      reviewId: basis.sourceId,
    });
    if (!pair?.originalReviewId || !pair.originalQaId) return null;
    const original = await reviewDetail(ctx, projectId, pair.originalReviewId);
    if (!original?.questions.some((item) => item.id === pair.originalQaId)) return null;
    return { kind: 'compare', href: comparisonPath(projectId, pair.qaItemId, pair.reviewId) };
  }
  if (progress.status !== 'gap_found' && progress.status !== 'studied') return null;
  const gap = observations.findLast(isVerifiedGap);
  const link = gap ? await sourceLink(ctx, projectId, gap) : null;
  return link ? { kind: 'review', href: link.href } : null;
}

export async function projectSkillMap(ctx: ServiceContext, projectId: string, skillId?: string) {
  const project = await readProject(ctx, projectId);
  if (!project) return null;
  const [role, inactive, roles] = await Promise.all([
    roleForProject(project, project.materialTopics),
    inactivePersonalSkills(ctx, project),
    projectRoles(),
  ]);
  const observations = await readSkillObservations(
    ctx,
    projectId,
    role.skills.flatMap((a) => a.topics.map((t) => t.skillId)),
  );
  const areas = role.skills
    .map((area) => ({
      id: area.areaId,
      title: area.title,
      topics: area.topics.flatMap((topic) => {
        const history = observations.filter((o) => o.skillId === topic.skillId);
        if (topic.deprecated && !history.length) return [];
        const { progress, basis } = skillStateBasis(history);
        return [
          {
            id: topic.skillId,
            active: !topic.deprecated && !inactive.has(topic.skillId),
            title: topic.title,
            status: progress.status,
            source: basis ? sourceNames[basis.kind] : '岗位知识点',
            basis,
          },
        ];
      }),
    }))
    .filter((a) => a.topics.length);
  const topic = areas.flatMap((a) => a.topics).find((t) => t.id === skillId);
  if (skillId && !topic) return null;
  const basis = topic?.basis;
  // Only show an event when its archived source still resolves in this account.
  const timeline = topic
    ? await Promise.all(
        observations
          .filter(
            (o) =>
              o.skillId === topic.id &&
              (o.kind === 'lesson_completed' ||
                isVerifiedGap(o) ||
                demonstratedAnswer(o) ||
                reviewedRetakeAnswer(o)),
          )
          .slice(-8)
          .reverse()
          .map(async (o) => ({
            id: o.id,
            at: o.createdAt,
            name: sourceNames[o.kind],
            quote: o.answerEvidence?.quote,
            summary: o.summary,
            link: await sourceLink(ctx, projectId, o),
          })),
      )
    : [];
  const selected = topic
    ? {
        timeline: timeline.filter((o) => o.link),
        title: topic.title,
        status: topic.status,
        source: topic.source,
        skillId: topic.id,
        active: topic.active,
        summary: basis?.summary,
        quote: basis?.answerEvidence?.quote,
        date: basis?.createdAt,
        link: basis ? await sourceLink(ctx, projectId, basis) : null,
        comparisons: await completedRetakes(ctx, projectId, { skillId: topic.id }),
        criteria: role.criteria
          .filter((c) => c.skillId === topic.id && !c.deprecated)
          .map((c) => c.description),
      }
    : null;
  return {
    duties: project.intakeSnapshot
      ? await coreDutyProgress(
          ctx,
          projectId,
          snapshotSchema.parse(project.intakeSnapshot),
          observations,
        )
      : null,
    completedLessons: new Set(
      observations
        .filter((o) => o.kind === 'lesson_completed' && o.sourceType === 'lesson')
        .map((o) => o.sourceId),
    ).size,
    projectTitle: projectHeading(
      project.title,
      project.roleLabel,
      roles.map((entry) => entry.name),
    ),
    roleName: role.name,
    selected,
    route:
      projectRoute(project)?.map((a) => ({
        title: a.title,
        skillIds: a.skills.map((s) => s.skillId),
      })) ?? null,
    areas: areas.map((a) => ({
      ...a,
      topics: a.topics.map(({ id, title, status, source, basis }) => ({
        id,
        title,
        status,
        source,
        at: basis?.createdAt ?? null,
      })),
    })),
  };
}
