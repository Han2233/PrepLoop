import { createHash } from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { projectPlanVersion } from '../../lib/config-version';
import {
  questionName,
  type ActionRanking,
  type ReportQuestion,
  type ReviewActionItem,
} from '../../lib/review-detail';
import type { generateStructured } from '../ai';
import { ModelCallError } from '../ai/types';
import {
  actionPlanPrompt,
  rankReviewActions,
  type ActionPlanInput,
} from '../agents/planner/actions';
import { findJobByKey } from '../db/repositories/jobs';
import { listPendingReviewActions } from '../db/repositories/reviews';
import { actionPlans, learningTasks, reviews } from '../db/schema';
import {
  actionState,
  groupActions,
  rankActions,
  type ActionGroup,
  type RouteSkillArea,
} from '../domain/review-actions';
import { JobFailure } from '../jobs/types';
import type { JobHandler } from '../jobs/worker';
import type { ServiceContext } from './context';
import { enqueueJob } from './jobs';
import { projectForVersion, projectRoute } from './project-role';
import { reviewDetail } from './review-detail';

export const actionPlanJobType = 'review.plan_actions';
const payloadSchema = z.object({ projectId: z.uuid(), reviewId: z.uuid() });
const planVersion = actionPlanPrompt.id + '@' + actionPlanPrompt.version;
const planKey = (reviewId: string) => 'action-plan:' + reviewId + ':' + planVersion;

/** Ask the learning planner to order a published review's follow-up actions (O1-17). */
export function queueActionPlan(ctx: ServiceContext, projectId: string, reviewId: string) {
  return enqueueJob(ctx, {
    type: actionPlanJobType,
    idempotencyKey: planKey(reviewId),
    payload: { projectId, reviewId },
  });
}

/** A review's follow-up actions, merged per skill for study, in question order. */
export function reviewActionGroups(questions: readonly ReportQuestion[]) {
  return groupActions(
    questions.flatMap((q) =>
      q.findings.flatMap((f) =>
        f.action && f.skillId && f.verdict !== 'withdraw'
          ? [{ findingId: f.id, questionId: q.id, skillId: f.skillId, activity: f.action.type }]
          : [],
      ),
    ),
  );
}

function routeVersion(projectId: string, route: RouteSkillArea[]) {
  const hash = createHash('sha256').update(JSON.stringify(route)).digest('hex').slice(0, 8);
  return projectPlanVersion(projectId) + '#' + hash;
}

const issueLabels = {
  knowledge_gap: '知识缺口',
  unclear_expression: '表达不清',
  missing_project_detail: '项目细节不足',
  insufficient_context: '上下文不足',
} as const;

/** What the planner sees: the route by title and each action with its feedback, under short keys. */
export function actionPlanInput(
  groups: readonly ActionGroup[],
  questions: readonly ReportQuestion[],
  route: readonly RouteSkillArea[] | null,
): ActionPlanInput {
  const findings = new Map(
    questions.flatMap((q) => q.findings.map((f) => [f.id, { f, q }] as const)),
  );
  const area = (skillId: string) => {
    const index = route?.findIndex((a) => a.skills.some((s) => s.skillId === skillId)) ?? -1;
    return index < 0 ? null : index + 1;
  };
  const title = (group: ActionGroup) =>
    route?.flatMap((a) => a.skills).find((s) => s.skillId === group.skillId)?.title ??
    findings.get(group.findingIds[0]!)?.f.skill ??
    group.skillId;
  return {
    route: route?.map((a) => ({ area: a.title, skills: a.skills.map((s) => s.title) })) ?? null,
    actions: groups.map((group, i) => ({
      key: 'A' + (i + 1),
      type: group.activity,
      skill: title(group),
      area: area(group.skillId),
      feedback: group.findingIds.flatMap((id) => {
        const entry = findings.get(id);
        return entry
          ? [
              {
                question: questionName(entry.q),
                issue: entry.f.issueType ? issueLabels[entry.f.issueType] : null,
                claim: entry.f.claim,
                advice: entry.f.action?.instruction ?? '',
              },
            ]
          : [];
      }),
    })),
  };
}

export function createActionPlanHandler(generate?: typeof generateStructured): JobHandler {
  return async ({ ctx, job, signal, checkpoint }) => {
    const parsed = payloadSchema.safeParse(job.payload);
    if (!parsed.success) throw new JobFailure('action_plan_invalid_input', false);
    const { projectId, reviewId } = parsed.data;
    const done = { status: 'succeeded' as const, step: 'saved', state: {} };
    const report = await reviewDetail(ctx, projectId, reviewId);
    if (!report) throw new JobFailure('action_plan_source_missing', false);
    const groups = reviewActionGroups(report.questions);
    if (!groups.length) return done;
    const route = projectRoute(await projectForVersion(ctx, projectId, report.roleVersion));
    await checkpoint({ step: 'planning', state: {} });
    try {
      const { output, promptRef, responseModel, requestedModel } = await rankReviewActions(
        actionPlanInput(groups, report.questions, route),
        { ...ctx, related: { type: 'review', id: reviewId } },
        signal,
        generate,
      );
      signal.throwIfAborted();
      const items = output.order.map(({ key, reason }) => {
        const { key: groupKey, activity, skillId, findingIds } = groups[Number(key.slice(1)) - 1]!;
        return { key: groupKey, activity, skillId, findingIds, reason };
      });
      await ctx.db.transaction(async (db) => {
        await checkpoint({ step: done.step, state: done.state }, db);
        await db
          .insert(actionPlans)
          .values({
            ownerId: ctx.ownerId,
            projectId,
            reviewId,
            routeVersion: route ? routeVersion(projectId, route) : null,
            route,
            items,
            promptRef,
            model: responseModel ?? requestedModel,
          })
          .onConflictDoNothing();
      });
    } catch (error) {
      if (!(error instanceof ModelCallError)) throw error;
      if (error.code === 'provider_error')
        throw new JobFailure(
          'action_plan_provider_error',
          error.httpStatus === null || error.httpStatus === 429 || error.httpStatus >= 500,
        );
      throw new JobFailure('action_plan_invalid_output', error.code === 'invalid_schema');
    }
    return done;
  };
}

/**
 * A review's follow-up actions as the review page and learning space show them (O1-17): merged
 * per skill, in the planner's order with its reasons once it has ranked them, and whether each is
 * still to do. Before that, or when planning failed, they follow the route order without reasons.
 */
export async function reviewActionItems(
  ctx: ServiceContext,
  projectId: string,
  reviewId: string,
  questions: readonly ReportQuestion[],
): Promise<{ ranking: ActionRanking; items: ReviewActionItem[] }> {
  const groups = reviewActionGroups(questions);
  if (!groups.length) return { ranking: 'planned', items: [] };
  const findingIds = groups.flatMap((g) => g.findingIds);
  const [[plan], tasks, job] = await Promise.all([
    ctx.db
      .select({ items: actionPlans.items, route: actionPlans.route })
      .from(actionPlans)
      .where(
        and(
          eq(actionPlans.ownerId, ctx.ownerId),
          eq(actionPlans.projectId, projectId),
          eq(actionPlans.reviewId, reviewId),
        ),
      )
      .orderBy(desc(actionPlans.createdAt))
      .limit(1),
    ctx.db
      .select({ findingId: learningTasks.originFindingId, status: learningTasks.status })
      .from(learningTasks)
      .where(
        and(
          eq(learningTasks.ownerId, ctx.ownerId),
          eq(learningTasks.projectId, projectId),
          eq(learningTasks.origin, 'finding'),
          inArray(learningTasks.originFindingId, findingIds),
        ),
      ),
    findJobByKey(ctx, actionPlanJobType, planKey(reviewId)),
  ]);
  let route = plan?.route ?? null;
  if (!plan) {
    const [report] = await ctx.db
      .select({ version: reviews.roleConfigVersion })
      .from(reviews)
      .where(
        and(
          eq(reviews.ownerId, ctx.ownerId),
          eq(reviews.projectId, projectId),
          eq(reviews.id, reviewId),
          eq(reviews.status, 'completed'),
        ),
      );
    if (report) route = projectRoute(await projectForVersion(ctx, projectId, report.version));
  }
  const status = new Map(tasks.flatMap((t) => (t.findingId ? [[t.findingId, t.status]] : [])));
  return {
    ranking: plan
      ? 'planned'
      : job?.status === 'queued' || job?.status === 'running'
        ? 'pending'
        : 'unavailable',
    items: rankActions(groups, plan?.items ?? null, route).map(
      ({ key, activity, findingIds, questionIds, reason }) => ({
        key,
        activity,
        findingIds,
        questionIds,
        reason,
        state: actionState({ findingIds }, status),
      }),
    ),
  };
}

/**
 * Every interview's open follow-up actions from its newest report, for the learning space
 * (O1-17): merged per skill for study and in the planner's order with its reasons.
 */
export async function pendingActionsByReview(ctx: ServiceContext) {
  const rows = await listPendingReviewActions(ctx);
  const reviewIds = [...new Set(rows.map((r) => r.reviewId))];
  const plans = reviewIds.length
    ? await ctx.db
        .select({
          reviewId: actionPlans.reviewId,
          items: actionPlans.items,
          route: actionPlans.route,
        })
        .from(actionPlans)
        .where(and(eq(actionPlans.ownerId, ctx.ownerId), inArray(actionPlans.reviewId, reviewIds)))
        .orderBy(desc(actionPlans.createdAt))
    : [];
  return reviewIds.map((reviewId) => {
    const own = rows.filter((r) => r.reviewId === reviewId);
    const plan = plans.find((p) => p.reviewId === reviewId);
    const groups = groupActions(
      own.map((r) => ({
        findingId: r.findingId,
        questionId: r.qaItemId,
        skillId: r.skillId,
        activity: r.activity,
      })),
    );
    const { projectId, projectTitle, interviewedAt } = own[0]!;
    return {
      reviewId,
      projectId,
      projectTitle,
      interviewedAt,
      ranking: (plan ? 'planned' : 'unavailable') as ActionRanking,
      items: rankActions(groups, plan?.items ?? null, plan?.route ?? null).map((g) => ({
        key: g.key,
        activity: g.activity,
        findingIds: g.findingIds,
        reason: g.reason,
        instructions: g.findingIds.map((id) => own.find((r) => r.findingId === id)!.instruction),
      })),
    };
  });
}
