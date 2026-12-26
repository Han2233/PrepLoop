import type { z } from 'zod';
import {
  currentDiagram,
  type AuthoredDiagram,
  type LessonDiagram,
  type LessonTeachingBasis,
} from '../../../lib/lesson';
import type { LessonWidget } from '../../../lib/lesson-widget';
import { widgetReviewText } from '../../domain/lesson-widget';
import { capacityMaximum, capacityTrace, eventTrace } from '../../../lib/interactive-lesson';
import { generateStructured } from '../../ai';
import type { CallContext } from '../../ai/call-record';
import type { JudgmentPlan } from './judgment';
import { lessonBasis } from './lesson-basis';
import { auditContract, type AuditContract } from './audit-contract';
import {
  diagramLines,
  auditFields,
  indexedLines,
  linkedEdits,
  recheckIssue,
  targetLines,
  type RetainedChecks,
} from './audit-links';
import { auditReading, auditOutline, needsStatistics } from './audit-scope';
import { assessEdits } from './assessment';
import type { Expectations } from './independent';
import { lessonEvidence } from './lesson-evidence';
import { anchoredSpoken, deliveryReviewIssues, spokenChecks } from './delivery-review';
import {
  openingIdentifiers,
  readingEdits,
  readingIssues,
  unexplained,
  type ReadingCheck,
} from './reading-checks';
import {
  auditInstructionsFor,
  lessonOpeningPrompt,
  lessonPrompt,
  personalLessonVersion,
  publicLessonPrompt,
  lessonRevisionPrompt,
} from './prompts';
import {
  currentLessonAuditSchema,
  tutorSchema,
  type AuthoredLessonDraft,
  type LessonDraft,
  type LessonAudit,
} from './schema';

export interface RouteNeighbor {
  title: string;
  exercise: string;
}
export interface LessonSequence {
  previous?: RouteNeighbor & {
    lesson?: {
      id: string;
      teaching: { title: string; body: string; narration: string; diagram?: LessonDiagram }[];
      questions: string[];
    };
  };
  next?: RouteNeighbor;
}

export interface LessonMaterials {
  role: string;
  skill: string;
  exercise?: string;
  sequence?: LessonSequence;
  learningGoal?: string;
  learnerGoal?: string;
  questionReferences?: string[];
  personalAngles?: string[];
  personalGoal?: boolean;
  teachingBasis?: LessonTeachingBasis;
  criteria: string[];
  requirements: string[];
  passages: { number: number; title: string; text: string }[];
  feedback: { question: string; claim: string; quotes: string[]; instruction: string } | null;
}

// Production examples describe the shape without seeding a scenario, vocabulary, or decision.
function example(experiment?: JudgmentPlan['visualExperiment']): AuthoredLessonDraft {
  let opening: AuthoredDiagram = {
    kind: 'flow',
    direction: 'right',
    nodes: [
      { id: 'given', label: '题中条件', role: 'event' },
      { id: 'result', label: '与之有关的结果', role: 'outcome' },
    ],
    edges: [{ from: 'given', to: 'result', label: '导致' }],
    caption: '本题中图上两个具体对象的关系。',
  };
  if (experiment === 'capacity')
    opening = {
      kind: 'capacity',
      period: '时段',
      unit: '件',
      arrivals: [2, 1],
      capacity: 1,
      queueLimit: 1,
      caption: '调整每个时段能处理的数量。',
    };
  if (experiment === 'event_order')
    opening = {
      kind: 'event_order',
      slots: [{ id: 'item', label: '示意对象', initial: '起始值' }],
      events: [
        { op: 'set', target: 'item', label: '写入第一种值', value: '甲' },
        { op: 'set', target: 'item', label: '写入第二种值', value: '乙' },
      ],
      caption: '交换两步，比较留下的值。',
    };
  return {
    title: '本次要解决的工作问题',
    objectives: ['学完后能独立完成的事。'],
    steps: [
      {
        title: '当前要解决的问题',
        body: '用题设中的事实讲清一个容易误判的地方。',
        narration: '说一句与本题有关、听完能照做的话。',
        ...(opening.kind === 'flow' && { focus: ['given'] }),
        sourceNumbers: [],
        diagram: opening,
      },
      {
        title: '后续要处理的问题',
        body: '说明这一步如何用上新条件。',
        narration: '自然地说清这一步怎么判断。',
        sourceNumbers: [],
        ...(experiment === 'widget' && {
          widgetPlan: {
            type: 'simulation' as const,
            goal: '学员改变题中的一个量，看到与本步判断有关的结果跟着变化。',
          },
        }),
      },
    ],
    practice: [],
  };
}

function offlineLesson(
  materials: LessonMaterials,
  decisionPlan?: JudgmentPlan,
): AuthoredLessonDraft {
  const exercise = materials.exercise ?? materials.feedback?.instruction;
  const explanation = materials.passages[0]?.text ?? materials.criteria[0] ?? materials.skill;
  return {
    title: (materials.skill + '练习').slice(0, 100),
    objectives: [(materials.criteria[0] ?? materials.skill).slice(0, 480)],
    steps: [
      {
        title: '看清这个决定依赖的事实',
        body: explanation.slice(0, 2400),
        narration: '先看图里“题目给的事实”。本次选择要能用这些事实说得通。',
        focus: ['facts', 'choice'],
        sourceNumbers: materials.passages.length ? [1] : [],
        diagram: {
          kind: 'flow',
          direction: 'right',
          nodes: [
            { id: 'facts', label: '题目给的事实' },
            { id: 'choice', label: '取决于它的选择', role: 'decision' },
          ],
          edges: [{ from: 'facts', to: 'choice' }],
          caption: '用题目给的事实说明一次选择。',
        },
      },
      {
        title: '换个条件再看',
        body: '如果使这次选择成立的条件变了，原来的做法也需要重新判断。',
        narration: '比较前后两个场景时，先指出改变的条件，再看它能否影响原来的选择。',
        sourceNumbers: [],
      },
    ],
    practice:
      exercise && (!decisionPlan || decisionPlan.variation)
        ? [
            {
              kind: 'short_answer',
              prompt: exercise.slice(0, 1200),
              answer: materials.criteria.join('；').slice(0, 1400) || explanation.slice(0, 1400),
              explanation: '对照题中给出的事实，说明为什么在这个条件下这样做。',
            },
          ]
        : [],
  };
}
function currentDraft(draft: LessonDraft): AuthoredLessonDraft {
  return {
    ...draft,
    steps: draft.steps.map(({ diagram, ...step }) => {
      const drawn = diagram && currentDiagram(diagram);
      return drawn ? { ...step, diagram: drawn } : step;
    }),
  };
}

export async function generateLesson(
  materials: LessonMaterials,
  ctx: CallContext,
  signal?: AbortSignal,
  generate = generateStructured,
  revision?: { draft: LessonDraft; edits: LessonAudit['edits']; preserve?: RetainedChecks },
  decisionPlan?: JudgmentPlan,
  segment?: Parameters<typeof tutorSchema>[2],
) {
  const experiment = segment === 'opening' ? undefined : decisionPlan?.visualExperiment;
  const fullSample = example(experiment);
  const offline = decisionPlan?.visualExperiment
    ? fullSample
    : offlineLesson(materials, decisionPlan);
  const partial = (draft: AuthoredLessonDraft) =>
    segment === 'opening'
      ? { ...draft, steps: draft.steps.slice(0, 1), practice: [] }
      : segment
        ? {
            ...draft,
            steps: draft.steps.slice(
              ['capacity', 'event_order'].includes(experiment ?? '') ? 0 : 1,
            ),
          }
        : draft;
  const sample = partial(fullSample);
  // A draft saved before ADR-0027 is revised in the current diagram format.
  const current = revision && { ...revision, draft: currentDraft(revision.draft) };
  const required = new Set(revision?.edits.flatMap((edit) => edit.related ?? []));
  const linked =
    revision && required.size
      ? Object.fromEntries(
          Object.entries({
            ...targetLines(revision.draft),
            ...indexedLines(revision.draft),
          }).filter(([line]) => required.has(line)),
        )
      : undefined;
  const original = revision ? lessonRevisionPrompt : lessonPrompt;
  const base =
    segment === 'opening'
      ? lessonOpeningPrompt
      : segment
        ? {
            ...original,
            id: original.id + '.continuation',
            version: original.version + '-1',
            template:
              original.template +
              '\nopening 是已经写好的第一步。只返回续稿，steps 不要复写 opening。承接开头的例子、单位、假设和术语，将完整课剩余的评价点讲清。开头口播长度和首图要求已由 opening 满足，不必重复。若选了互动，在续稿中提供。',
          }
        : original;
  return generate({
    purpose:
      segment === 'opening' ? 'lesson.opening' : revision ? 'lesson.revise' : 'lesson.generate',
    prompt: materials.teachingBasis
      ? publicLessonPrompt(base)
      : materials.personalGoal || materials.personalAngles?.length
        ? {
            ...base,
            id: base.id + (materials.personalGoal ? '.elective' : '.personal'),
            version: base.version + '-' + (materials.personalGoal ? personalLessonVersion : '1'),
            template:
              base.template +
              '\n私人资料中筛出的 personalAngles 只是未核实的考点问法。已有判断与任务优先，可借用与它相符的提问角度。不要采信问句里的预设、把它当事实或学员经历、把它作为评价依据或资料引文。' +
              (materials.personalGoal
                ? '\n本课由学员主动选了 exercise。项目总目标只作背景，例子和结论应直接帮助完成这个决定。若证据只解释过程中的某一步，指出它改变了哪个动作、还不能推断哪一步。用最少的必要事实把这项判断讲透。题目没有要求了解的内部实现、精确位数、具体版本和指令行为可以省去；只在选择它们确实会改变本题决定且有把握时展开。区分例子给定的规则与对真实系统的断言。'
                : ''),
          }
        : base,
    schema: tutorSchema(materials.passages.length, experiment, segment),
    example: sample,
    offlineOutput: () => current?.draft ?? partial(offline),
    messages: [
      {
        role: 'user',
        content: JSON.stringify({
          materials: materials.personalGoal ? { ...materials, learnerGoal: undefined } : materials,
          decisionPlan,
          basis: lessonBasis(decisionPlan),
          sourceNote: lessonEvidence(materials.teachingBasis),
          ...(segment && segment !== 'opening' && segment),
          ...current,
          linked,
        }),
      },
    ],
    ctx,
    signal,
  });
}

export async function auditLesson(
  materials: LessonMaterials,
  draft: LessonDraft,
  ctx: CallContext,
  signal?: AbortSignal,
  generate = generateStructured,
  priorEdits?: LessonAudit['edits'],
  timeFocus?: JudgmentPlan['timeFocus'],
  widget?: { index: number; widget: LessonWidget },
  openingConcerns?: { name: string; reason: string }[],
  decisionPlan?: Pick<JudgmentPlan, 'judgment' | 'demonstration' | 'boundaries' | 'workedExample'>,
  expectations?: Expectations,
  contract: AuditContract = 'classic',
) {
  const draftFields = auditFields(draft);
  // The reviewer reads the widget's declared configuration and initial state (ADR-0026).
  const widgetField = widget && 'step-' + (widget.index + 1) + '.widget';
  if (widget && widgetField) draftFields.set(widgetField, widgetReviewText(widget.widget));
  const fields = [...draftFields.values()];
  const timingClaim = fields.some(
    (field) =>
      /缓存/.test(field) &&
      /回填/.test(field) &&
      /写库|提交|删除/.test(field) &&
      /必须|只有|一定|保证|不可能|必然|必要条件/.test(field),
  );
  const teachingSteps = draft.steps.map((step, index) => ({
    id: 'step-' + (index + 1),
    title: step.title,
  }));
  const reviewKinds: ('statistics' | 'population' | 'progression')[] = [];
  if (
    needsStatistics(fields) ||
    decisionPlan?.workedExample?.probe?.kind === 'rows' ||
    decisionPlan?.workedExample?.probe?.kind === 'rank'
  )
    reviewKinds.push('statistics', 'population');
  if (materials.sequence) reviewKinds.push('progression');
  const reviews = reviewKinds.map((kind) => ({
    kind,
    field: 'step-1.narration',
    conclusion: 'supported' as const,
    reason: '此处讲解能用所给材料说明。',
  }));
  // Line identifiers let the reviewer point to a literal sentence without putting user text in the system example.
  const evidenceLines = auditReading(draftFields);
  const labelLines = diagramLines(draft);
  const currentLines = { ...evidenceLines, ...labelLines };
  // Questions, titles and widgets have no sentence IDs. The reviewer may
  // cite their present field as evidence, but this never makes it writable.
  const otherFields = [...draftFields].filter(
    ([key]) => !/^step-\d+\.(body|narration|caption)$/u.test(key),
  );
  const indexed = contract === 'grouped' ? indexedLines(draft, draftFields) : undefined;
  const recheckTargets = { ...currentLines, ...Object.fromEntries(otherFields), ...indexed };
  const checkedPlan = !!decisionPlan?.boundaries;
  const narration = 'step-1.narration';
  const identifiers = openingIdentifiers(draftFields.get(narration) ?? '');
  const interactiveReadings = draft.steps.flatMap((step, i): object[] => {
    const diagram = step.diagram;
    const field = 'step-' + (i + 1) + '.diagram';
    if (diagram?.kind === 'event_order')
      return [
        {
          field,
          slots: diagram.slots.map((s) => s.label),
          original: eventTrace(diagram, false),
          swapped: eventTrace(diagram, true),
        },
      ];
    if (diagram?.kind !== 'capacity') return [];
    const capacities = [
      ...new Set([
        diagram.capacity,
        diagram.referenceCapacity ?? diagram.capacity,
        0,
        capacityMaximum(diagram),
      ]),
    ];
    return [
      {
        field,
        trials: capacities.map((capacity) => ({
          capacity,
          periods: capacityTrace(diagram, capacity),
        })),
      },
    ];
  });
  const reading: ReadingCheck = {
    opening: identifiers.map((_, i) => ({ term: '#' + (i + 1), role: 'label', gloss: null })),
    comparison: null,
  };
  const taskFields = new Map(materials.criteria.map((value, i) => ['criterion-' + (i + 1), value]));
  if (materials.exercise) taskFields.set('exercise', materials.exercise);
  const sample = {
    moreIssues: false,
    rechecks: (priorEdits ?? []).map((_, i) => ({
      prior: i + 1,
      outcome: 'resolved' as const,
      line: Object.keys(evidenceLines)[0]!,
      reason: '在当前稿定位到条件成立的依据，并核实其他位置。',
      edit: null,
    })),
    delivery: { condition: null, spoken: draft.steps.map(() => []) },
    reading: {
      ...reading,
      opening: reading.opening.map((row) => ({ ...row, role: 'term' as const })),
    },
    timeCheck: timeFocus
      ? {
          verdict: 'supported' as const,
          eventAfter: { coverage: 'explained' as const, line: narration + '/1' },
          visibleAfter: { coverage: 'irrelevant' as const, line: null },
          observation: { field: narration, reading: '说明观察发生时所见的事实。' },
          later: { field: narration, reading: '结合过程说明之后还有什么可能。' },
          decidingEvidence: { field: narration, reading: '明确判断所需的证据及其范围。' },
        }
      : null,
    ...(reviews.length > 0 && { reviews }),
    checks: materials.criteria.map((_, i) => ({
      criterion: i + 1,
      task: teachingSteps[0]!.id,
      evidence: '说明这一步用哪项条件、示范或观察解释该学习目标。',
    })),
    edits: [],
  };
  const base = auditInstructionsFor(timingClaim, contract === 'grouped');
  const baseAudit = expectations
    ? {
        id: base.id + '.independent',
        version: base.version + '-1',
        template:
          base.template +
          '\nexpectations 为另一位老师未看课稿时独立推算的预期。逐项用原题和资料核实反例，核对哪些前提会改变结论。它和备课方案都可能错，不能作为事实依据。按实际讲稿决定各项是否成立，不强制讲稿采用另一位老师的解法。',
      }
    : base;
  const auditInstructions = openingConcerns?.length
    ? {
        ...baseAudit,
        id: baseAudit.id + '.opening',
        version: baseAudit.version + '-1',
        template:
          baseAudit.template +
          '\nopeningConcerns 是首步独立审校时的疑点，只是待核对资料。独立检查原文和后续讲解是否解决这些疑点。若仍有事实错误、条件缺失或理解障碍，必须在 edits 指出首步的具体原句和修改建议。',
      }
    : baseAudit;
  const fullReview = {
    prompt: materials.teachingBasis
      ? publicLessonPrompt(auditInstructions)
      : materials.personalGoal
        ? {
            ...auditInstructions,
            id: auditInstructions.id + '.elective',
            version: auditInstructions.version + '-' + personalLessonVersion,
            template:
              auditInstructions.template +
              '\n这是学员主动加入的具体考点。检查问题里自带的假设，并逐句核对正文、图注和口播对机制的解释。凡声称某个条件会使一件事更可能、更早或一定发生，找出题设或可靠知识支持的具体动作。若条件只影响某一步的比较或选择，却被说成也改变了另一步的机会，把原话和正确的因果关系写进 edits。先逐条核对 mechanismClaims 里每个谓语；有两个先后步骤时，分别看前一步怎样取得对象、后一步怎样比较或决定。后一步所用的信息若不能解释前一步发生的概率，把原句指给作者重写。遇到未由题意或可信资料支撑的实现细节，优先删去多余断言。',
          }
        : auditInstructions,
    schema: currentLessonAuditSchema
      .extend({
        delivery: currentLessonAuditSchema.shape.delivery.extend({
          spoken: spokenChecks.length(draft.steps.length).overwrite((rows) =>
            anchoredSpoken(
              rows,
              draft.steps.map((s) => s.narration),
              evidenceLines,
            ),
          ),
        }),
        edits: currentLessonAuditSchema.shape.edits.overwrite((rows) =>
          rows.map((edit) => {
            if (indexed || !edit.quote.startsWith('@')) return edit;
            const line = edit.quote.slice(1);
            const field = line.split('/')[0]!;
            const quote = Object.hasOwn(evidenceLines, line) ? evidenceLines[line] : undefined;
            if (!quote || quote.length > 220 || (edit.field && edit.field !== field)) return edit;
            return { ...edit, field, quote };
          }),
        ),
        checks: currentLessonAuditSchema.shape.checks.length(materials.criteria.length),
        reviews: currentLessonAuditSchema.shape.reviews
          .unwrap()
          .length(reviewKinds.length)
          .optional(),
        reading: currentLessonAuditSchema.shape.reading.extend({
          opening: currentLessonAuditSchema.shape.reading.shape.opening.length(identifiers.length),
        }),
      })
      .superRefine((audit, ctx) => {
        if (
          audit.moreIssues === true &&
          (!audit.edits.length || audit.edits.every((e) => e.severity === 'polish'))
        ) {
          ctx.addIssue({
            code: 'custom',
            path: ['moreIssues'],
            message: 'An incomplete review must identify at least one blocking correction.',
          });
        }
        if (checkedPlan && audit.moreIssues === undefined)
          ctx.addIssue({
            code: 'custom',
            path: ['moreIssues'],
            message: 'Specify whether there are further unresolved findings.',
          });
        if (
          (checkedPlan || audit.rechecks?.length || priorEdits?.some((e) => e.verify)) &&
          recheckIssue(audit, priorEdits ?? [], recheckTargets, draftFields.values())
        ) {
          ctx.addIssue({
            code: 'custom',
            path: ['rechecks'],
            message: 'Address each prior issue in order with current evidence or a blocking edit.',
          });
        }
        audit.edits.forEach((edit, index) => {
          if (
            edit.criteria?.some((id) => id > materials.criteria.length) ||
            (checkedPlan && (!edit.verify || !edit.related)) ||
            edit.related?.some((id) => !Object.hasOwn(indexed ?? currentLines, id))
          )
            ctx.addIssue({
              code: 'custom',
              path: ['edits', index, 'related'],
              message: 'Use listed line identifiers only and give a concrete verification rule.',
            });
        });
        const anchors = linkedEdits(draft, audit.edits) ?? audit.edits;
        for (const message of readingIssues(audit.reading, draftFields)) {
          ctx.addIssue({ code: 'custom', path: ['reading'], message });
        }
        for (const message of deliveryReviewIssues(
          audit.delivery,
          draftFields,
          taskFields,
          anchors,
          (step, start, length) =>
            ctx.addIssue({
              code: 'custom',
              path: ['delivery', 'spoken', step, 0, 'gloss'],
              message: 'Quote the spoken explanation heard at first use.',
              params: { start, length },
            }),
        )) {
          ctx.addIssue({ code: 'custom', path: ['delivery'], message });
        }
        const timing = audit.timeCheck;
        if (!timing && timeFocus) {
          ctx.addIssue({
            code: 'custom',
            path: ['timeCheck'],
            message: 'Review the temporal decision named by the lesson plan.',
          });
        }
        if (timing) {
          const paths = [timing.eventAfter, timing.visibleAfter];
          if (
            paths.every((p) => p.coverage === 'irrelevant') ||
            paths.some((p) =>
              p.coverage === 'explained'
                ? !p.line ||
                  !Object.hasOwn(evidenceLines, p.line) ||
                  (!!timeFocus && !p.line.includes('.narration/'))
                : p.line !== null,
            ) ||
            (timing.verdict === 'supported' && paths.some((p) => p.coverage === 'missing'))
          ) {
            ctx.addIssue({
              code: 'custom',
              path: ['timeCheck'],
              message:
                'Identify a displayed sentence for each explained path; mark absent relevant paths missing and revise them.',
            });
          }
          const refs = [
            timing.observation.field,
            timing.later.field,
            timing.decidingEvidence.field,
          ];
          if (
            refs.some(
              (ref) =>
                !draftFields.has(ref) || !/^step-\d+\.(body|narration|diagram|caption)$/.test(ref),
            ) ||
            (timeFocus && !timing.later.field.endsWith('.narration')) ||
            (timing.verdict === 'revise' &&
              !anchors.some((e) =>
                refs.some(
                  (ref) => (!e.field || e.field === ref) && draftFields.get(ref)?.includes(e.quote),
                ),
              ))
          ) {
            ctx.addIssue({
              code: 'custom',
              path: ['timeCheck'],
              message:
                'Identify actual teaching fields, use narration for the planned later outcome, and quote one of them in a required edit.',
            });
          }
        }
        if (
          audit.checks.length !== materials.criteria.length ||
          audit.checks
            .toSorted((a, b) => a.criterion - b.criterion)
            .some(
              (check, i) =>
                check.criterion !== i + 1 ||
                (check.task !== null && !teachingSteps.some((step) => step.id === check.task)),
            )
        ) {
          ctx.addIssue({
            code: 'custom',
            path: ['checks'],
            message:
              'Provide one audit check in order per criterion; reference an actual teaching step.',
          });
        }
        if (audit.checks.some((check) => check.task === null) && !audit.edits.length) {
          ctx.addIssue({
            code: 'custom',
            path: ['edits'],
            message: 'A missing explanation needs a concrete edit.',
          });
        }
        const reviews = audit.reviews ?? [];
        if (
          reviews.length !== reviewKinds.length ||
          !reviewKinds.every((kind) => reviews.some((r) => r.kind === kind)) ||
          reviews.some(
            (r) =>
              !draftFields.has(r.field) ||
              (r.kind === 'progression' && r.field.startsWith('question-')) ||
              (r.conclusion === 'revise' &&
                !anchors.some(
                  (e) =>
                    (!e.field || e.field === r.field) &&
                    draftFields.get(r.field)?.includes(e.quote),
                )),
          )
        )
          ctx.addIssue({
            code: 'custom',
            path: ['reviews'],
            message:
              'Review each requested kind once at a listed draft field. A revise verdict needs an edit quoting that field.',
          });
        audit.edits.forEach((edit, index) => {
          const located = edit.field
            ? draftFields.get(edit.field)?.includes(edit.quote)
            : fields.some((field) => field.includes(edit.quote));
          if (!located || /^@step-\d+\./u.test(edit.quote))
            ctx.addIssue({
              code: 'custom',
              path: ['edits', index, 'quote'],
              params: { rule: 'invalid_reference' },
              message: 'Quote a contiguous passage of the draft.',
            });
        });
      }),
  };
  const { prompt, schema: release } = fullReview;
  const wire = auditContract(contract, {
    priorCount: priorEdits?.length ?? 0,
    criteriaCount: materials.criteria.length,
    reviewKinds,
    steps: teachingSteps.map((step) => step.id),
    openingCount: identifiers.length,
    temporal: Boolean(timeFocus),
    currentLines,
    indexed,
  });
  const answer = { ...sample, ...(contract !== 'classic' && { reviews }) };
  const result = await generate({
    purpose: 'lesson.audit',
    prompt:
      contract === 'classic'
        ? prompt
        : {
            ...prompt,
            id: prompt.id + '.' + contract,
            version: prompt.version + '-1',
            template:
              prompt.template +
              '\n本次必填项以结构表为准。专项审核和复核都按要求的顺序填，没有项目就填 []。每个漏教目标必须有对应的阻断意见，criteria 写上该目标编号。',
          },
    schema: wire
      ? wire.transform((audit): z.input<typeof release> => audit).pipe(release)
      : release,
    example: answer,
    offlineOutput: () => ({ ...answer, reading }),
    messages: [
      {
        role: 'user',
        content: JSON.stringify({
          materials: {
            role: materials.role,
            skill: materials.skill,
            learnerGoal: materials.learnerGoal,
            learningGoal: materials.learningGoal,
            exercise: materials.exercise,
            criteria: materials.criteria,
            feedback: materials.feedback,
            passages: materials.passages,
            sequence: materials.sequence,
            ...(materials.teachingBasis && { teachingBasis: materials.teachingBasis }),
          },
          teachingSteps,
          draft: auditOutline(draft),
          ...(decisionPlan && {
            decisionPlan: {
              judgment: decisionPlan.judgment,
              demonstration: decisionPlan.demonstration,
              boundaries: decisionPlan.boundaries,
              workedExample: decisionPlan.workedExample,
            },
          }),
          basis: lessonBasis(decisionPlan),
          sourceNote: lessonEvidence(materials.teachingBasis),
          expectations,
          priorEdits:
            contract === 'classic'
              ? priorEdits
              : priorEdits?.map((e, i) => ({ ...e, prior: i + 1 })),
          ...(priorEdits?.length && { recheckFields: otherFields.map(([key]) => key) }),
          labelLines,
          ...(indexed && {
            groupedTargets: Object.keys(indexed),
            chunks: Object.fromEntries(
              Object.entries(indexed).filter(([id]) => id.includes('/chunk-')),
            ),
          }),
          ...(openingConcerns?.length && { openingConcerns }),
          timeFocus,
          evidenceLines,
          ...(materials.personalGoal && {
            mechanismClaims: Object.keys(evidenceLines).filter((key) =>
              /更可能|更有可能|更容易|更大机会|优先被|一定成功|一定会|必然会/.test(
                evidenceLines[key]!,
              ),
            ),
          }),
          openingIdentifiers: identifiers,
          interactiveReadings,
          ...(widget &&
            widgetField && {
              widgets: {
                [widgetField]: {
                  title: widget.widget.config.title,
                  description: widget.widget.description,
                  initialState: widget.widget.config.state,
                  summary: widget.widget.config.summary,
                  targets: widget.widget.config.targets.map((t) => t.label),
                },
              },
            }),
          reviewKinds,
          fieldNames: [...draftFields.keys()],
        }),
      },
    ],
    ctx,
    signal,
  });
  const { edits, assessments } = assessEdits(result.output, draft, draftFields);
  for (const required of readingEdits(result.output.reading, draftFields)) {
    // A first-use warning can cover the entire opening even though the
    // reviewer already named each missing term in a narrower sentence.
    const terms =
      required.severity === 'clarity' ? unexplained(result.output.reading, draftFields) : [];
    const index = edits.findIndex((edit) => {
      if (edit.field && edit.field !== required.field) return false;
      if (required.instruction.length + 1 + edit.instruction.length > 320) return false;
      return (
        edit.quote === required.quote ||
        (edit.field === required.field &&
          terms.length > 0 &&
          required.quote.includes(edit.quote) &&
          terms.every(
            ({ term }) =>
              edit.quote.includes(term) &&
              required.quote.indexOf(term) ===
                required.quote.indexOf(edit.quote) + edit.quote.indexOf(term),
          ))
      );
    });
    const rule = required.severity === 'critical' ? 'comparison' : 'opening';
    if (index < 0) {
      edits.push(required);
      assessments.push({ raw: 'program', rule, criteria: [] });
    } else {
      assessments[index]!.rule = rule;
      const edit = edits[index]!;
      edits[index] = {
        ...edit,
        field: required.field,
        severity: !edit.severity || edit.severity === 'critical' ? 'critical' : required.severity,
        instruction: required.instruction + ' ' + edit.instruction,
      };
    }
  }
  // Each check carries its own criterion number and evidence. Never infer a missing number.
  const checks = result.output.checks.toSorted((a, b) => a.criterion - b.criterion);
  return { ...result, assessments, output: { ...result.output, checks, edits } };
}
