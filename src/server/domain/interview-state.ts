import { exerciseFormat } from '../../lib/exercise-format';
import { publicCardSchema } from './public-card';
import type { ClosingExchange } from '../../lib/interview-closing';
import type { SupplementSource } from '../../lib/fact-supplement';
import { z } from 'zod';
import type { InterviewPressure, SessionOptions } from '../../lib/interview-session';
import { defaultInterviewPressure } from '../../lib/interview-session';
import { defaultInterviewSettings, maxFollowUpsSchema } from '../../lib/interviews';
import type {
  InterviewDecision,
  MainQuestion,
  MaterialAssessment,
} from '../agents/interviewer/schema';
import type { RoleConfig } from '../content/role-config';

const topicSchema = z.strictObject({
  focus: z.string().trim().min(1),
  skillIds: z.array(z.string()),
  angle: z
    .enum([
      'motivation',
      'collaboration',
      'adaptation',
      'expectations',
      'ownership',
      'outcome',
      'tradeoff',
      'scenario',
      'practice',
      'diagnosis',
      'reflection',
      'experience',
    ])
    .optional(),
  contextSkillId: z.string().optional(),
  materialQuestion: z
    .strictObject({ itemId: z.uuid(), text: z.string().min(1).max(900) })
    .optional(),
  practice: z
    .strictObject({
      format: exerciseFormat.optional(),
      taskBrief: z.string().trim().min(1).max(600).optional(),
      publicCard: publicCardSchema.optional(),
      allowHandoff: z.literal(true).optional(),
      approach: z.enum([
        'baseline',
        'clarify_foundation',
        'explain',
        'apply',
        'different_judgment',
      ]),
      routeExercise: z.string().trim().min(1).max(600).optional(),
      recentQuestions: z.array(z.string().trim().min(1).max(600)).max(5),
      // A chosen personal topic can inform the question without becoming review evidence.
      personalSkillId: z.string().optional(),
      criterionRotation: z.int().nonnegative().optional(),
      criterionId: z.string().min(1).optional(),
      newScenario: z.literal(true).optional(),
    })
    .optional(),
});
export type InterviewTopic = z.infer<typeof topicSchema>;
export type InterviewStatus =
  'not_started' | 'asking' | 'awaiting_answer' | 'deciding' | 'completed' | 'abandoned';
export interface InterviewCall {
  invocationId: string;
  attempt: number;
  promptRef: string;
}
interface DecisionRecord {
  proposal: InterviewDecision | null;
  call: InterviewCall | null;
  applied: 'follow_up' | 'next_question' | 'completed';
  override: 'follow_up_limit' | 'time_budget' | 'invalid_probe' | null;
}
export interface InterviewTurn extends MainQuestion {
  seq: number;
  parentSeq: number | null;
  mainIndex: number;
  followUpIndex: number;
  call: InterviewCall | null;
  answer: string | null;
  answerAudioId?: string;
  answeredAt?: string;
  presentedAt?: string;
  publishedAt?: string;
  acknowledgedAt?: string;
  reviewScope?: string[];
  recheckRequirements?: true;
  prepared?: true;
  materialCheck?: MaterialAssessment;
  recovery?: 'invalid_json' | 'invalid_schema' | 'truncated' | 'empty_content' | 'wait_timeout';
  decisionMs?: number;
  skippedAt?: string;
  skipped?: true;
  hintLevel?: 1 | 2;
  decision: DecisionRecord | null;
}
export interface GrillingStage {
  readonly stage: 0 | 1 | 2 | 3 | 4;
  readonly name: string;
  readonly focus: string;
}

export const PROJECT_DEEP_DIVE_MAX_FOLLOW_UPS = 5;

export const PROJECT_DEEP_DIVE_STAGES: readonly GrillingStage[] = [
  {
    stage: 0,
    name: '背景目标与个人主导',
    focus: '厘清项目背景、核心业务目标，以及候选人本人的真实分工与主导边界',
  },
  {
    stage: 1,
    name: '关键取舍与权衡',
    focus: '追问核心方案选型背后的权衡依据、放弃的备选方案及其代价',
  },
  {
    stage: 2,
    name: '量化指标与归因证明',
    focus: '核实核心结果指标的口径、基线对比、归因逻辑以及如何排除其他干扰因素',
  },
  {
    stage: 3,
    name: '线上翻车与异常兜底',
    focus: '探测真实故障、边界失效、异常回滚或风险应急预案的定位与止损机制',
  },
  {
    stage: 4,
    name: '10x 量级/预算/资源约束加压',
    focus: '施加 10 倍量级增长、预算减半或关键资源受限等极端约束，检验方案演进与抗压上限',
  },
] as const;

export function grillingStageForIndex(index: number): GrillingStage {
  const clamped = Math.min(Math.max(0, Math.trunc(index)), PROJECT_DEEP_DIVE_STAGES.length - 1);
  return PROJECT_DEEP_DIVE_STAGES[clamped]!;
}

export function grillingStageForState(
  state: Pick<InterviewState, 'session' | 'status' | 'followUpIndex'>,
): GrillingStage | undefined {
  if (state.session?.round !== 'project_deep_dive') return undefined;
  const stageIndex = state.status === 'deciding' ? state.followUpIndex + 1 : state.followUpIndex;
  return grillingStageForIndex(stageIndex);
}

export function effectiveInterviewPressure(
  state: Pick<InterviewState, 'pressure' | 'session'>,
): InterviewPressure {
  return state.pressure ?? state.session?.pressure ?? defaultInterviewPressure;
}

export function defaultMaxFollowUpsForRound(
  round: SessionOptions['round'] | undefined,
  configured: number,
): number {
  return round === 'project_deep_dive' ? PROJECT_DEEP_DIVE_MAX_FOLLOW_UPS : configured;
}

export interface InterviewState {
  closing?: ClosingExchange;
  closingLease?: { id: string; expiresAt: number };
  status: InterviewStatus;
  guidedPractice?: true;
  materialInterview?: { materialId: string };
  session?: SessionOptions;
  pressure?: InterviewPressure;
  /** Number of scheduled questions before the optional topics in the plan. */
  plannedMainCount?: number;
  retake?: {
    supplements?: SupplementSource[];
    reviewId: string;
    qaItemId: string;
    followUpIndex: number;
    devilMode?: true;
    context: { speakerRole: 'candidate' | 'interviewer'; text: string }[];
  };
  plan: InterviewTopic[];
  roleId: string;
  roleVersion: string;
  questionsVersion: string;
  rubricVersion: string;
  maxFollowUps: number;
  mainIndex: number;
  followUpIndex: number;
  turns: InterviewTurn[];
}
export function createInterviewState(
  role: RoleConfig,
  topics: readonly InterviewTopic[],
  maxFollowUps = Math.min(defaultInterviewSettings.maxFollowUps, role.followUpPolicy.maxFollowUps),
): InterviewState {
  const plan = z.array(topicSchema).parse(topics);
  const skills = new Set(
    role.skills.flatMap((area) => area.topics.filter((t) => !t.deprecated).map((t) => t.skillId)),
  );
  if (plan.some((topic) => topic.skillIds.some((id) => !skills.has(id))))
    throw new Error('Unknown interview plan skill.');
  return {
    status: 'not_started',
    plan,
    roleId: role.roleId,
    roleVersion: role.version,
    questionsVersion: role.questionsVersion,
    rubricVersion: role.rubricVersion,
    maxFollowUps: maxFollowUpsSchema.parse(maxFollowUps),
    mainIndex: 0,
    followUpIndex: 0,
    turns: [],
  };
}

type InterviewEvent =
  | { type: 'start' | 'abandon' | 'present_follow_up' | 'apply_limit' }
  | { type: 'skip'; skippedAt?: string }
  | { type: 'recover_main'; draft: MainQuestion; reason: NonNullable<InterviewTurn['recovery']> }
  | { type: 'skip_invalid_probe' }
  | {
      type: 'present_main';
      draft: MainQuestion;
      call: InterviewCall;
      materialCheck?: MaterialAssessment;
    }
  | { type: 'present_material'; targetCriterionIds: string[] }
  | { type: 'answer'; text: string; answeredAt?: string; answerAudioId?: string }
  | { type: 'decision'; proposal: InterviewDecision; call: InterviewCall };

const minuteMs = 60_000;

export function remainingTime(state: InterviewState) {
  if (state.session?.minutes === undefined) return Infinity;
  const used = state.turns.reduce((duration, turn) => {
    const finishedAt = turn.answeredAt ?? turn.skippedAt;
    if (!turn.presentedAt || !finishedAt) return duration;
    const elapsed = Date.parse(finishedAt) - Date.parse(turn.presentedAt);
    return Number.isFinite(elapsed) ? duration + Math.max(0, elapsed) : duration;
  }, 0);
  return state.session.minutes * minuteMs - used;
}

function mainAnswerBudget(topic: InterviewTopic | undefined) {
  return topic?.practice?.format === 'task' ? 8 * minuteMs : 3 * minuteMs;
}

export function canAskNextMain(state: InterviewState) {
  const index = state.mainIndex + 1;
  const next = state.plan[index];
  if (!next) return false;
  const remaining = remainingTime(state);
  if (state.plannedMainCount === undefined || index < state.plannedMainCount) return remaining > 0;
  return remaining >= mainAnswerBudget(next);
}

/** Reserve time for the scheduled main questions before allowing an optional probe. */
export function shouldSkipProbe(state: InterviewState) {
  const reserve = state.plan
    .slice(state.mainIndex + 1, state.plannedMainCount ?? state.plan.length)
    .reduce((sum, topic) => sum + mainAnswerBudget(topic), minuteMs);
  return state.followUpIndex >= state.maxFollowUps || remainingTime(state) < reserve;
}

/** Pure transitions. Only the program assigns question order, parentage and final actions. */
export function advanceInterview(state: InterviewState, event: InterviewEvent): InterviewState {
  const latest = state.turns.at(-1);
  switch (event.type) {
    case 'start':
      if (state.status !== 'not_started') break;
      return { ...state, status: state.plan.length ? 'asking' : 'completed' };
    case 'abandon':
      if (state.status === 'completed' || state.status === 'abandoned') return state;
      return { ...state, status: 'abandoned' };
    case 'recover_main':
    case 'present_material':
    case 'present_main':
    case 'present_follow_up': {
      if (state.status !== 'asking') break;
      let draft: MainQuestion;
      let call: InterviewCall | null;
      if (event.type === 'present_material') {
        const source = state.plan[state.mainIndex]?.materialQuestion;
        if (!state.materialInterview || state.followUpIndex || !source) break;
        draft = {
          question: source.text,
          basis: null,
          questionTemplateId: null,
          targetCriterionIds: event.targetCriterionIds,
        };
        call = null;
      } else if (event.type === 'recover_main') {
        if (
          !state.session ||
          state.followUpIndex ||
          state.retake ||
          event.draft.basis ||
          event.draft.questionTemplateId ||
          event.draft.targetCriterionIds.length ||
          (event.draft.material &&
            (state.plan[state.mainIndex]?.practice?.format !== 'task' ||
              state.plan[state.mainIndex]?.practice?.taskBrief !== event.draft.material))
        )
          break;
        draft = event.draft;
        call = null;
      } else if (event.type === 'present_main') {
        if (state.followUpIndex !== 0) break;
        draft = event.draft;
        call = event.call;
      } else {
        const recorded = latest?.decision;
        if (
          !state.followUpIndex ||
          recorded?.applied !== 'follow_up' ||
          recorded.proposal?.decision !== 'follow_up' ||
          !recorded.call
        )
          break;
        const { question, targetCriterionIds, answerQuote } = recorded.proposal;
        draft = {
          question,
          targetCriterionIds,
          questionTemplateId: null,
          basis: { source: 'answer', quote: answerQuote },
        };
        call = recorded.call;
      }
      const seq = state.turns.length + 1;
      const turn: InterviewTurn = {
        ...draft,
        ...(event.type === 'recover_main' && { recovery: event.reason }),
        ...(event.type === 'present_main' &&
          draft.material &&
          event.materialCheck?.usable && {
            materialCheck: event.materialCheck,
          }),
        call,
        seq,
        parentSeq: state.followUpIndex ? seq - state.followUpIndex : null,
        mainIndex: state.mainIndex,
        followUpIndex: state.followUpIndex,
        answer: null,
        decision: null,
      };
      return { ...state, status: 'awaiting_answer', turns: [...state.turns, turn] };
    }
    case 'skip': {
      if (state.status !== 'awaiting_answer' || !latest) break;
      const turns = [
        ...state.turns.slice(0, -1),
        {
          ...latest,
          skipped: true as const,
          ...(event.skippedAt && { skippedAt: event.skippedAt }),
        },
      ];
      return {
        ...state,
        turns,
        ...(!canAskNextMain({ ...state, turns })
          ? { status: 'completed' as const }
          : { status: 'asking' as const, mainIndex: state.mainIndex + 1, followUpIndex: 0 }),
      };
    }
    case 'answer':
      if (state.status !== 'awaiting_answer' || !latest) break;
      if (!event.text.trim() || event.text.includes('\0'))
        throw new Error('Expected a nonempty answer.');
      return {
        ...state,
        status: 'deciding',
        turns: [
          ...state.turns.slice(0, -1),
          {
            ...latest,
            answer: event.text,
            answeredAt: event.answeredAt,
            ...(event.answerAudioId ? { answerAudioId: event.answerAudioId } : {}),
          },
        ],
      };
    case 'skip_invalid_probe':
    case 'apply_limit':
    case 'decision': {
      if (state.status !== 'deciding' || !latest) break;
      const atLimit = state.followUpIndex >= state.maxFollowUps;
      const skipProbe = shouldSkipProbe(state);
      if (event.type === 'apply_limit' && !skipProbe) break;
      if (event.type === 'skip_invalid_probe' && (!state.session || state.retake || skipProbe))
        break;
      const timedOut = remainingTime(state) <= 0;
      const proposal = event.type === 'decision' ? event.proposal : null;
      const followUp = proposal?.decision === 'follow_up' && !skipProbe;
      const whenMovingOn = canAskNextMain(state) ? 'next_question' : 'completed';
      const applied = followUp ? 'follow_up' : whenMovingOn;
      const decision: DecisionRecord = {
        proposal,
        call: event.type === 'decision' ? event.call : null,
        applied,
        override:
          event.type === 'skip_invalid_probe'
            ? 'invalid_probe'
            : timedOut || (skipProbe && !atLimit && proposal?.decision !== 'next_question')
              ? 'time_budget'
              : atLimit && proposal?.decision !== 'next_question'
                ? 'follow_up_limit'
                : null,
      };
      const turns = [...state.turns.slice(0, -1), { ...latest, decision }];
      switch (applied) {
        case 'follow_up':
          return { ...state, turns, status: 'asking', followUpIndex: state.followUpIndex + 1 };
        case 'next_question':
          return {
            ...state,
            turns,
            status: 'asking',
            mainIndex: state.mainIndex + 1,
            followUpIndex: 0,
          };
        case 'completed':
          return { ...state, turns, status: 'completed' };
      }
    }
  }
  throw new Error('Invalid interview transition: ' + state.status + ' / ' + event.type);
}
