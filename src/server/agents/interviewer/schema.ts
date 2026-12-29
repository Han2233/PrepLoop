import type { ExerciseFormat } from '../../../lib/exercise-format';
import { handoffQuestion } from '../../domain/interview-library';
import { hasJoinedQuestions } from '../../domain/question-scope';
import type { InterviewPressure, SessionOptions } from '../../../lib/interview-session';
import type { ArchetypeProfile } from '../../../lib/role-archetype';
import type { GrillingStage, InterviewTopic } from '../../domain/interview-state';
import { z } from 'zod';
import type { DocumentKind } from '../../../lib/project-documents';

export const materialAssessment = z.object({
  usable: z.boolean(),
  supported: z.string().max(260),
  unconfirmed: z.string().max(260),
});
export type MaterialAssessment = z.infer<typeof materialAssessment>;

export interface InterviewMaterials {
  roleName: string;
  session?: { round: SessionOptions['round']; angle: NonNullable<InterviewTopic['angle']> };
  pressure?: InterviewPressure;
  grillingStage?: GrillingStage;
  archetype?: Pick<ArchetypeProfile, 'archetype' | 'label' | 'pressureFocusHints'>;
  priorTurnsSummary?: { mainIndex: number; question: string; answerSummary: string }[];
  depth?: {
    format: ExerciseFormat;
    allowHandoff?: boolean;
    branches?: { when: string; ask: string }[];
  };
  personalAngles?: string[];
  materialOpportunity?: boolean;
  visibleMaterial?: string;
  continuationQuote?: string;
  focus: string;
  practice?: {
    newScenario?: boolean;
    approach: 'baseline' | 'clarify_foundation' | 'explain' | 'apply' | 'different_judgment';
    recentQuestions: string[];
    routeExercise?: string;
    selectedPersonalTopic: boolean;
  };
  round: { number: number; total: number };
  documents: Record<DocumentKind, string>;
  history: { mainIndex: number; followUpIndex: number; question: string; answer: string | null }[];
  criteria: { criterionId: string; description: string }[];
  otherCriteria?: { criterionId: string; description: string }[];
  templates: { questionTemplateId: string; prompt: string }[];
  rules: { when: string; ask: string }[];
}

const text = z
  .string()
  .trim()
  .min(1)
  .refine((value) => !value.includes('\0'));
const question = text.max(600);
const quote = text.max(240);
const comparable = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\s]/gu, '');

export function isConciseQuestion(value: string) {
  return Array.from(value).length <= 260 && (value.match(/[?？]+/gu)?.length ?? 0) <= 1;
}

// A route exercise is private to the interviewer. An explicit request to decide
// from a dataset needs the figures in the visible question too.
function missingFigures(exercise: string | undefined, question: string) {
  return (
    exercise &&
    (exercise.match(/[0-9０-９]+/gu)?.length ?? 0) >= 2 &&
    (question.match(/[0-9０-９]+/gu)?.length ?? 0) < 2 &&
    /^(?:请)?(?:根据|依据|结合|基于|参照)[^，。？：]{0,20}(?:数据|数值|数字|报表|表格)[，。：]/u.test(
      question,
    )
  );
}
const conciseQuestionMessage =
  'Ask one question in at most 260 characters. Retain only the facts needed for the decision.';
const targetCriterionIds = z.array(z.string());
const basis = z.strictObject({ source: z.enum(['resume', 'answer']), quote });
const basicQuestionDraft = z.strictObject({
  question,
  material: text.max(650).optional(),
  openQuestion: z.boolean().optional(),
  basis: basis.nullable(),
  questionTemplateId: z.string().nullable(),
  targetCriterionIds,
});
export const mainQuestionDraft = basicQuestionDraft.extend({
  spokenTargets: z
    .array(z.strictObject({ criterionId: text, questionQuote: quote }))
    .min(2)
    .max(8)
    .optional(),
});
export type MainQuestion = z.infer<typeof mainQuestionDraft>;

const probeReason = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('extension'), anchorQuote: quote }),
  z.strictObject({ kind: z.literal('missing_answer'), requestedQuote: quote }),
  z.strictObject({ kind: z.literal('unsupported_claim'), assertedQuote: quote }),
  z.strictObject({
    kind: z.literal('failure_between_steps'),
    goalQuote: quote,
    firstStepQuote: quote,
    secondStepQuote: quote,
  }),
]);

const decision = z.discriminatedUnion('decision', [
  z.strictObject({
    decision: z.literal('follow_up'),
    question,
    answerQuote: quote,
    probeReason: probeReason.optional(),
    targetCriterionIds,
    rationale: text.max(400),
  }),
  z.strictObject({
    decision: z.literal('next_question'),
    continuationQuote: quote.nullable().optional(),
    rationale: text.max(400),
    targetCriterionIds: z.array(z.string()).length(0),
  }),
]);
export type InterviewDecision = z.infer<typeof decision>;

function matchesSourceText(haystack: string, needle: string) {
  if (haystack.includes(needle)) return true;
  const normNeedle = comparable(needle);
  return normNeedle.length >= 4 && comparable(haystack).includes(normNeedle);
}

function validCriteria(materials: InterviewMaterials, ids: string[]) {
  return (
    new Set(ids).size === ids.length &&
    ids.every((id) => materials.criteria.some((c) => c.criterionId === id))
  );
}

export function repeatedMainQuestion(materials: InterviewMaterials, questionText: string) {
  if (!materials.practice) return false;
  const current = comparable(questionText);
  return [
    ...materials.practice.recentQuestions,
    ...materials.history.map((turn) => turn.question),
  ].some((earlier) => comparable(earlier) === current);
}

function recycledCase(materials: InterviewMaterials, questionText: string) {
  const normalize = (s: string) => s.normalize('NFKC');
  const skeleton = (s: string) => comparable(normalize(s).replace(/\d+(?:\.\d+)?%?/gu, '#'));
  const quantities = (s: string) =>
    new Set(
      normalize(s)
        .replace(/\s/gu, '')
        .match(/\d+(?:\.\d+)?(?:%|[\p{L}]{1,2})/gu),
    );
  const values = quantities(questionText);
  const hasNumbers = /\d/u.test(questionText);
  return [
    ...(materials.practice?.recentQuestions ?? []),
    ...materials.history.filter((t) => !t.followUpIndex).map((t) => t.question),
  ].some((prior) => {
    // Replacing only quantities leaves the same decision and wording.
    if (hasNumbers && skeleton(prior) === skeleton(questionText)) return true;
    if (values.size < 3) return false;
    const before = comparable(prior);
    const after = comparable(questionText);
    // Small counts can recur even in unrelated scenarios. Require shared wording near the figures.
    const numberContexts = [...after.matchAll(/\d+(?:\.\d+)?%?/gu)].map(({ index, 0: value }) =>
      after.slice(Math.max(0, index - 2), index + value.length + 2),
    );
    if (numberContexts.filter((context) => before.includes(context)).length < 2) return false;
    const previous = quantities(prior);
    const common = [...values].filter((value) => previous.has(value)).length;
    return common >= 3 && common >= 0.75 * Math.min(previous.size, values.size);
  });
}

const caseReference =
  /^(?:(?:好|明白|接着|继续)[,，。]?\s*)?(?:还是(?:同一(?:个|件|次)|那(?:个|件|次|批|组|笔|条|段)|这(?:个|件|次|批|组|笔|条|段))|沿用(?:上一题|上次|刚才)|(?:刚才|上次|上一场)(?:那|这)(?:道|个|次|批|组)|那[0-9０-９一二三四五六七八九十两百]+(?:件|条|名|人|份|批|个|组))/u;

function missingCaseReference(materials: InterviewMaterials, draft: MainQuestion) {
  const question = draft.question.trim();
  if (caseReference.test(question) && !draft.material) return true;
  const visible = [
    draft.material ?? '',
    draft.basis?.quote ?? '',
    ...materials.history
      .filter((turn) => turn.mainIndex === materials.history.at(-1)?.mainIndex)
      .flatMap((turn) => [turn.question, turn.answer ?? '']),
  ];
  // Definite numerical comparisons need both values. Count only what was
  // disclosed, not the private route exercise or the reference itself.
  const pair =
    /(?:这|那|上述|前述|以上)(?:两|俩|二|2)(?:个|笔|项|组|份)?(?:数字|数值|金额|数额|价格|报价|比例|单价|数目)/u;
  const reference = pair.exec(question.normalize('NFKC'));
  if (reference) {
    const context = [reference.input.slice(0, reference.index), ...visible]
      .join(' ')
      .normalize('NFKC');
    const values = context.match(
      /\d+(?:[.,]\d+)*|[零〇一二三四五六七八九十百千万亿两]+(?=[元块万亿%])|百分之[零一二三四五六七八九十百]+/gu,
    );
    if ((values?.length ?? 0) < 2) return true;
  }
  // A definite reference to a group needs a visible antecedent, even in the middle of a sentence.
  return [
    ...question.matchAll(
      /(?:那|^这(?=[批组][\p{Script=Han}]{2,10}(?:时|前|后)[，,]))(?:批|组)([\p{Script=Han}]{2})/gu,
    ),
  ].some(([, subject]) => subject && !visible.some((text) => text.includes(subject)));
}

// A compressed exercise can accidentally refer to labels that were never introduced.
function missingOptionContext(exercise: string | undefined, questionText: string) {
  if (!exercise) return false;
  const question = questionText.normalize('NFKC');
  const labels = question.match(
    /(?<![A-Z])([A-Z甲乙丙丁])\s*[、,和与或/]\s*([A-Z甲乙丙丁])(?![A-Z])/u,
  );
  if (!labels || labels[1] === labels[2]) return false;
  const [pair, first, second] = labels;
  if (!first || !second) return false;
  const source = exercise.normalize('NFKC');
  if (!source.includes(first) || !source.includes(second)) return false;
  const context = question.replace(pair, '');
  return !context.includes(first) || !context.includes(second);
}

const singleDecisionMessage = 'Ask one short question. Leave secondary tasks for later.';

function isSingleSpokenQuestion(text: string) {
  const normalized = text.normalize('NFKC');
  return (
    isConciseQuestion(text) &&
    !hasJoinedQuestions(normalized) &&
    !/(?:什么|哪[一个项些份种条里]|怎么|如何|谁)[^。?]{0,22}并(?:且)?(?:说明|解释|列出|验证)(?:你会|你要|要)?(?:如何|怎样|为什么|怎么|哪|什么|是否|谁)/u.test(
      normalized,
    ) &&
    !/(?:什么|哪(?:一|些|个|种|条|里)|怎么|如何|谁)[^。,.、?]{0,14}[,、](?:你(?:会|是|要)?|依据|又|还|再)?(?:根据|依据|想确认|要确认|想看|要看)?(?:怎么|为什么|如何|什么|哪(?:个|些|一|里)|谁(?:来|是|会))/u.test(
      normalized,
    ) &&
    !/[，,；;。]\s*(?:并且?|然后|再|又|同时|另外|接着|最后|以及)(?:请|你)?(?:也|要|会|需要)?(?:怎么|怎样|如何|哪些|谁|什么|为什么|解释|说明|列出|说说|给出|判断(?!这?是否)|核实|验证)/u.test(
      normalized,
    )
  );
}

// A single spoken comparison can explicitly ask for two outcomes. Keep each
// citation grounded in the same turn and never infer targets from the answer.
export function validSpokenTargets(draft: MainQuestion, candidates: readonly string[]) {
  const targets = draft.spokenTargets;
  if (!targets) return true;
  const ids = new Set(targets.map((t) => t.criterionId));
  return (
    !draft.material &&
    !draft.openQuestion &&
    draft.targetCriterionIds.length === 1 &&
    ids.has(draft.targetCriterionIds[0]!) &&
    targets.length >= 2 &&
    targets.length <= 8 &&
    ids.size === targets.length &&
    targets.every(
      ({ criterionId, questionQuote }) =>
        candidates.includes(criterionId) &&
        /[\p{L}\p{N}]/u.test(questionQuote) &&
        draft.question.includes(questionQuote),
    )
  );
}

export function mainQuestionSchema(materials: InterviewMaterials, recovery = false) {
  // The JSON Schema itself is a model instruction. Never advertise a field the turn cannot use.
  const fields =
    materials.session && materials.session.round !== 'hr' && !recovery
      ? materials.practice?.routeExercise && materials.otherCriteria?.length
        ? mainQuestionDraft
        : basicQuestionDraft
      : basicQuestionDraft.omit({ openQuestion: true });
  const shape: z.ZodType<MainQuestion, MainQuestion> = materials.materialOpportunity
    ? fields
    : fields.omit({ material: true });
  return shape.superRefine((draft, ctx) => {
    if (
      materials.depth &&
      !materials.depth.allowHandoff &&
      handoffQuestion.test(draft.question + (draft.material ?? ''))
    )
      ctx.addIssue({
        code: 'custom',
        path: ['question'],
        message: 'Ask about the main skill, not an incidental shift or handoff.',
      });
    if (
      materials.depth?.format === 'foundation' &&
      /你会先|第一步|优先核对|先查哪/u.test(draft.question)
    )
      ctx.addIssue({
        code: 'custom',
        path: ['question'],
        message: 'Ask directly about a principle, not a first action.',
      });
    if (
      draft.material &&
      (!materials.materialOpportunity ||
        draft.basis ||
        draft.questionTemplateId ||
        !/(?:材料|这[段份张几]|上面|下[面列]|记录|片段|表中)/u.test(draft.question))
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['material'],
        message:
          'Use material only in its designated slot and ask a question that directly refers to it.',
      });
    }
    if (
      (materials.materialOpportunity || materials.session) &&
      !draft.material &&
      /(?:看|根据|参考)(?:一下)?(?:这份材料|这份记录|这段材料|以下材料|下面的材料|这[几三两四五]行日志)/u.test(
        draft.question,
      )
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['material'],
        message: 'Include the material referred to in the spoken question.',
      });
    }
    if (materials.depth?.format === 'task') {
      const visible = draft.question + ' ' + (draft.material ?? '');
      const source = materials.practice?.routeExercise ?? '';
      const missingQuery =
        /\bselect\b[^。？]*\bfrom\b/iu.test(source) &&
        !/\bselect\b[^。？]*\bfrom\b/iu.test(visible);
      const dangling =
        !draft.material &&
        /(?:这|下|上|该)(?:条|份|段|张|组|幅|个|一)?(?:查询|SQL|代码|函数|表格?|图|原文|样例|输入|日志|数据集)/iu.test(
          draft.question,
        ) &&
        !/[：:\n]|\bselect\b/iu.test(draft.question);
      if (missingQuery || dangling)
        ctx.addIssue({
          code: 'custom',
          path: ['material'],
          message:
            'Include the complete task input in material. Preserve expressions, code and query placeholders.',
        });
    }
    if (materials.practice && !isConciseQuestion(draft.question))
      ctx.addIssue({ code: 'custom', path: ['question'], message: conciseQuestionMessage });
    if (missingFigures(materials.practice?.routeExercise, draft.question + (draft.material ?? '')))
      ctx.addIssue({
        code: 'custom',
        path: ['question'],
        params: { rule: 'numbers' },
        message: 'Include the figures needed.',
      });
    if (
      materials.session &&
      materials.session.round !== 'project_deep_dive' &&
      materials.pressure !== 'grilling' &&
      !isSingleSpokenQuestion(draft.question)
    )
      ctx.addIssue({
        code: 'custom',
        path: ['question'],
        params: { rule: 'multi_task' },
        message: singleDecisionMessage,
      });
    if (
      materials.session &&
      (materials.session.round === 'project_deep_dive' || materials.pressure === 'grilling') &&
      (Array.from(draft.question).length > 260 ||
        (draft.question.match(/[?？]+/gu)?.length ?? 0) > 2)
    )
      ctx.addIssue({
        code: 'custom',
        path: ['question'],
        params: { rule: 'multi_task' },
        message: singleDecisionMessage,
      });
    if (
      materials.session &&
      (missingOptionContext(
        materials.practice?.routeExercise,
        draft.question + (draft.material ? '\n' + draft.material : ''),
      ) ||
        /(?:分别|逐一|每[一项个]|各自).{1,40}[，,](?:并|再)?各(?:自|做|给|安排|提供|说|用|列)/u.test(
          draft.question,
        ))
    )
      ctx.addIssue({
        code: 'custom',
        path: ['question'],
        params: { rule: 'options' },
        message: 'Define the choices, then ask for just one decision.',
      });
    if (materials.session && missingCaseReference(materials, draft))
      ctx.addIssue({
        code: 'custom',
        path: ['question'],
        params: { rule: 'context' },
        message: 'State the facts of the scenario in this question. Do not assume an earlier case.',
      });
    if (materials.session && recycledCase(materials, draft.question))
      ctx.addIssue({
        code: 'custom',
        path: ['question'],
        params: { rule: 'repeat' },
        message: 'Use an independent situation instead of reusing the same inputs.',
      });
    if (repeatedMainQuestion(materials, draft.question))
      ctx.addIssue({
        code: 'custom',
        path: ['question'],
        params: { rule: 'repeat' },
        message: 'Main question already asked.',
      });
    if (
      (draft.openQuestion && draft.targetCriterionIds.length > 0) ||
      (materials.session &&
        materials.criteria.length &&
        !recovery &&
        !draft.openQuestion &&
        draft.targetCriterionIds.length !== 1)
    )
      ctx.addIssue({
        code: 'custom',
        path: ['targetCriterionIds'],
        message:
          'Choose exactly one criterion directly asked by this question, or mark an unmatched open question with openQuestion=true and no IDs.',
      });
    const available = materials.otherCriteria
      ? { ...materials, criteria: [...materials.criteria, ...materials.otherCriteria] }
      : materials;
    if (
      !validSpokenTargets(
        draft,
        available.criteria.map((c) => c.criterionId),
      )
    )
      ctx.addIssue({
        code: 'custom',
        path: ['spokenTargets'],
        message:
          'Include only unique, explicitly quoted targets from this spoken question, including its single focus. Otherwise omit spokenTargets.',
      });
    if (!validCriteria(available, draft.targetCriterionIds))
      ctx.addIssue({
        code: 'custom',
        path: ['targetCriterionIds'],
        message: 'Unknown or repeated criterion.',
      });
    if (
      draft.questionTemplateId !== null &&
      !materials.templates.some(
        (t) => t.questionTemplateId === draft.questionTemplateId && t.prompt === draft.question,
      )
    )
      ctx.addIssue({
        code: 'custom',
        path: ['questionTemplateId'],
        message: 'Template attribution requires the supplied original question.',
      });
    if (
      materials.session &&
      !draft.basis &&
      /(?:你的?简历(?:中|上|写|提)|你(?:刚才|前面|之前)?(?:说过|提到|提过|曾经|负责过|参与过|做过了)|你在.{1,35}期间(?:负责|完成|做了))/u.test(
        draft.question,
      )
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['basis'],
        message:
          'Quote the resume or prior answer behind this personal claim, or ask hypothetically.',
      });
    }
    if (
      materials.session &&
      /(?:你(?:刚才|刚刚|刚)说|你(?:刚才|刚刚|刚)提到)/u.test(draft.question) &&
      !(
        draft.basis?.source === 'answer' &&
        materials.history.at(-1)?.answer?.includes(draft.basis.quote)
      )
    )
      ctx.addIssue({
        code: 'custom',
        path: ['basis'],
        message: 'Refer to the latest answer only if the candidate actually gave one.',
      });
    if (draft.basis) {
      const { source, quote } = draft.basis;
      const found =
        source === 'resume'
          ? matchesSourceText(materials.documents.resume, quote)
          : materials.history.some((turn) =>
              turn.answer ? matchesSourceText(turn.answer, quote) : false,
            );
      if (!found)
        ctx.addIssue({
          code: 'custom',
          path: ['basis'],
          message: 'Personal evidence must match a candidate source.',
        });
    }
  });
}

export function explicitlySkipsQuestion(answer: string) {
  return /(?:^|[，,。！？；\s])(?:这个问题我(?:想|就)?(?:跳过|不回答)|我(?:想|要)跳过(?:这道题|这一题|这题)|(?:这道题|这一题|这题|这个问题)我(?:想跳过|要跳过|不(?:想|愿意|方便)(?:回答|答))|我(?:不想|不愿意|不方便)(?:回答|答)(?:这道题|这一题|这题|这个问题)|(?:我(?:还是)?|还是)?(?:换(?:下一题|个问题)|直接下一题|下一题吧))(?:[，。！？；,!?]|$)/u.test(
    answer.trim(),
  );
}

const uncertainClause =
  /没(?:有)?(?:做过|测过|试过|参与|接触|负责)|记不清|不方便|不清楚|不知道|不确定|跳过|无法确认/u;
const hypotheticalQuestion =
  /如果|假设|设想|假如|要是|通常|一般(?:来说|情况)|从原理|实践中|现在让你|重新设计|你会(?:怎么|如何)|如何改造|怎么改造|如何兜底|怎么兜底|多实例|翻十倍|10\s*倍/u;
const requestsPastDetail =
  /(?:过去|当时|那次|实际用的).{0,24}(?:什么|多少|哪|怎么|如何)|(?:怎么|如何|什么|多少).{0,12}(?:当时|那次)/u;

function canExtendAnswer(
  answer: string,
  anchor: string,
  question: string,
  pressure: InterviewPressure = 'standard',
) {
  if (!matchesSourceText(answer, anchor)) return false;
  if (!uncertainClause.test(answer)) return true;
  // In standard/grilling pressure modes, allow pivoting from "没测过/记不清" to a
  // hypothetical design probe instead of aborting depth, while never pressing for past facts.
  if (pressure === 'standard' || pressure === 'grilling') {
    return hypotheticalQuestion.test(question) && !requestsPastDetail.test(question);
  }
  // In supportive mode, keep the caveat strict so we only extend concrete clauses.
  const clauses = answer.split(/[。；!?！？\n]+|[，,](?=\s*(?:但|不过|具体))/u);
  return (
    hypotheticalQuestion.test(question) &&
    !requestsPastDetail.test(question) &&
    clauses.some((clause) => matchesSourceText(clause, anchor) && !uncertainClause.test(clause))
  );
}

export function followUpSchema(materials: InterviewMaterials, requireReason = false) {
  return decision.superRefine((draft, ctx) => {
    if (!validCriteria(materials, draft.targetCriterionIds))
      ctx.addIssue({
        code: 'custom',
        path: ['targetCriterionIds'],
        message: 'Unknown or repeated criterion.',
      });
    if (
      draft.decision === 'next_question' &&
      draft.continuationQuote &&
      !materials.history.at(-1)?.answer?.includes(draft.continuationQuote)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['continuationQuote'],
        message: 'Use words from the latest answer or omit the cue.',
      });
    }
    if (draft.decision === 'follow_up') {
      if (materials.depth && !materials.depth.allowHandoff && handoffQuestion.test(draft.question))
        ctx.addIssue({
          code: 'custom',
          path: ['question'],
          message: 'Stay on the candidate’s subject.',
        });
      if (draft.probeReason?.kind === 'extension') {
        const last = materials.history.at(-1);
        const anchor = draft.probeReason.anchorQuote;
        const allowsExtensionRound =
          materials.session &&
          ['professional', 'combined', 'project_deep_dive'].includes(materials.session.round);
        const hasScope =
          Boolean(materials.depth) || materials.session?.round === 'project_deep_dive';
        if (
          !allowsExtensionRound ||
          !hasScope ||
          comparable(anchor).length < 4 ||
          (!matchesSourceText(draft.answerQuote, anchor) &&
            !matchesSourceText(anchor, draft.answerQuote)) ||
          !canExtendAnswer(last?.answer ?? '', anchor, draft.question, materials.pressure)
        )
          ctx.addIssue({
            code: 'custom',
            path: ['probeReason'],
            message:
              'Only extend a concrete answer. Use hypothetical framing when the candidate expresses uncertainty.',
          });
      }
      if (materials.session && explicitlySkipsQuestion(materials.history.at(-1)?.answer ?? ''))
        ctx.addIssue({
          code: 'custom',
          path: ['decision'],
          message: 'Respect the candidate’s explicit request to skip this question.',
        });
      const maxQuestionMarks = materials.session ? 2 : 1;
      const maxQuestionLength =
        materials.session?.round === 'project_deep_dive' || materials.pressure === 'grilling'
          ? 340
          : 260;
      const conciseFollowUp =
        Array.from(draft.question).length <= maxQuestionLength &&
        (draft.question.match(/[?？]+/gu)?.length ?? 0) <= maxQuestionMarks;
      if (!conciseFollowUp)
        ctx.addIssue({ code: 'custom', path: ['question'], message: conciseQuestionMessage });
      const latestAnswer = materials.history.at(-1)?.answer ?? '';
      const quoteFound = materials.session
        ? matchesSourceText(latestAnswer, draft.answerQuote)
        : latestAnswer.includes(draft.answerQuote);
      if (!quoteFound)
        ctx.addIssue({
          code: 'custom',
          path: ['answerQuote'],
          message: 'Quote the latest candidate answer.',
        });
      if (materials.session) {
        const exchange = materials.history.filter(
          (t) => t.mainIndex === materials.history.at(-1)?.mainIndex,
        );
        const original = exchange[0]?.question ?? '';
        if (requireReason) {
          const latest = materials.history.at(-1);
          const answer = latest?.answer ?? '';
          const reason = draft.probeReason;
          const grounded =
            (!reason && materials.session.round === 'project_deep_dive') ||
            reason?.kind === 'extension' ||
            (reason?.kind === 'missing_answer'
              ? matchesSourceText(latest?.question ?? '', reason.requestedQuote) ||
                matchesSourceText(original, reason.requestedQuote)
              : reason?.kind === 'unsupported_claim'
                ? matchesSourceText(answer, reason.assertedQuote)
                : reason?.kind === 'failure_between_steps' &&
                  (materials.session.round === 'project_deep_dive' ||
                    materials.session.angle === 'scenario' ||
                    materials.session.angle === 'tradeoff' ||
                    materials.session.angle === 'outcome') &&
                  matchesSourceText(original, reason.goalQuote) &&
                  matchesSourceText(answer, reason.firstStepQuote) &&
                  matchesSourceText(answer, reason.secondStepQuote) &&
                  !reason.firstStepQuote.includes(reason.secondStepQuote) &&
                  !reason.secondStepQuote.includes(reason.firstStepQuote));
          if (!grounded)
            ctx.addIssue({
              code: 'custom',
              path: ['probeReason'],
              message: 'Use an eligible reason with direct quotes, or choose next_question.',
            });
        }
        const asksAboutValidity = /现行|当前有效|仍然有效|仍有效|已生效|何时生效|适用(?:的|哪)/u;
        const asksAboutStage = /哪.{0,3}(?:环节|阶段|个步骤|一步)/u;
        if (
          (asksAboutValidity.test(original) &&
            /最新|最近更新/u.test(draft.question) &&
            !/有效|现行|生效|适用|能(?:不)?能用|还(?:可)?以用|是否可用|该用哪/u.test(
              draft.question,
            )) ||
          (asksAboutStage.test(original) &&
            /哪.{0,3}(?:段时间|个时间点|个时段)/u.test(draft.question) &&
            !asksAboutStage.test(draft.question))
        )
          ctx.addIssue({
            code: 'custom',
            path: ['question'],
            params: { rule: 'drift' },
            message:
              'Preserve the original standard or dimension. Current applicability can differ from recency, and a process stage can differ from a time window.',
          });

        if (
          /(?:定在|设[在为到]|调到|要给|需要报)[^，。？！?]{0,8}(?:多少|几成|百分之几)/u.test(
            draft.question,
          ) &&
          !/(?:多少|几成|百分之几)/u.test(original)
        )
          ctx.addIssue({
            code: 'custom',
            path: ['question'],
            message: 'Clarify the original judgment instead of requiring a new numerical choice.',
          });
      }
      const current = comparable(draft.question);
      if (materials.history.some((turn) => comparable(turn.question) === current))
        ctx.addIssue({
          code: 'custom',
          path: ['question'],
          params: { rule: 'repeat' },
          message: 'Follow-up already asked.',
        });
    }
  });
}
