import { z } from 'zod';

const label = z.string().trim().min(1).max(48);
const caption = z.string().trim().min(1).max(480);
const count = z.int().min(0).max(100_000);

export const capacityDiagramSchema = z.strictObject({
  kind: z.literal('capacity'),
  unit: label,
  period: label,
  arrivals: z
    .array(count)
    .min(2)
    .max(8)
    .refine((values) => values.some((n) => n > 0), 'Include a period with arriving work.'),
  capacity: count,
  referenceCapacity: count.optional(),
  queueLimit: count,
  caption,
});
export type CapacityDiagram = z.infer<typeof capacityDiagramSchema>;

export function capacityTrace(diagram: CapacityDiagram, capacity: number) {
  let waiting = 0;
  return diagram.arrivals.map((arrivals) => {
    const ready = waiting + arrivals;
    const served = Math.min(ready, capacity);
    waiting = Math.min(diagram.queueLimit, ready - served);
    return { served, waiting, rejected: ready - served - waiting };
  });
}

const slotId = z.string().regex(/^[a-z][a-z0-9_]{0,19}$/);
const slot = z.strictObject({ id: slotId, label, initial: label });
const eventFields = { label, target: slotId };
const event = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('set'), ...eventFields, value: label }),
  z.strictObject({ op: z.literal('copy'), ...eventFields, source: slotId }),
]);
const orderData = z.strictObject({
  kind: z.literal('event_order'),
  slots: z.array(slot).min(1).max(4),
  events: z.tuple([event, event]),
  caption,
});
export type EventOrderDiagram = z.infer<typeof orderData>;

// Array snapshots follow the display order of slots. Both replays always start from the same data.
export function eventTrace({ slots, events }: EventOrderDiagram, reversed: boolean) {
  const values = new Map(slots.map((s) => [s.id, s.initial]));
  const snapshots = [Array.from(values.values())];
  for (const action of reversed ? [events[1], events[0]] : events) {
    values.set(action.target, action.op === 'set' ? action.value : values.get(action.source)!);
    snapshots.push(Array.from(values.values()));
  }
  return snapshots;
}

export const eventOrderDiagramSchema = orderData.superRefine((diagram, ctx) => {
  const { slots, events } = diagram;
  const ids = new Set(slots.map((s) => s.id));
  if (ids.size !== slots.length || new Set(slots.map((s) => s.label)).size !== slots.length) {
    ctx.addIssue({
      code: 'custom',
      path: ['slots'],
      message: 'Use distinct state identifiers and labels.',
    });
    return;
  }
  if (
    events[0].label === events[1].label ||
    events.some(
      (e) =>
        !ids.has(e.target) || (e.op === 'copy' && (!ids.has(e.source) || e.source === e.target)),
    )
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['events'],
      message: 'Name two distinct events and reference existing state slots.',
    });
    return;
  }
  const normal = eventTrace(diagram, false)[2]!;
  const swapped = eventTrace(diagram, true)[2]!;
  if (normal.every((value, i) => value === swapped[i])) {
    ctx.addIssue({
      code: 'custom',
      path: ['events'],
      message: 'Swapping the two events must change an observable final value.',
    });
  }
});

export function capacityMaximum(diagram: CapacityDiagram) {
  return Math.max(diagram.capacity, diagram.referenceCapacity ?? 0, ...diagram.arrivals);
}

// ---------------------------------------------------------------------------
// Universal declarative simulators (v2) — deterministic evaluators, zero eval.
// ---------------------------------------------------------------------------

const simId = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,31}$/);
const simTitle = z.string().trim().min(1).max(120);
const simLabel = z.string().trim().min(1).max(64);
const simUnit = z.string().trim().min(1).max(24);
const stateKey = z.string().trim().min(1).max(48);
const stateValue = z.string().trim().min(1).max(120);

const interleavingStepSchema = z.strictObject({
  actor: z.union([z.literal(0), z.literal(1)]),
  action: z.string().trim().min(1).max(160),
  stateChanges: z.record(stateKey, stateValue),
  anomaly: z.string().trim().min(1).max(240).optional(),
});

const interleavingScheduleSchema = z.strictObject({
  id: simId,
  label: simLabel,
  summary: z.string().trim().min(1).max(320),
  steps: z.array(interleavingStepSchema).min(3).max(6),
});

export const interleavingDiagramSchema = z
  .strictObject({
    kind: z.literal('interleaving'),
    title: simTitle,
    actors: z.tuple([simLabel, simLabel]),
    initialState: z.record(stateKey, stateValue),
    schedules: z.array(interleavingScheduleSchema).min(2).max(3),
    caption: z.string().trim().max(480).default(''),
  })
  .superRefine((spec, ctx) => {
    if (spec.actors[0] === spec.actors[1]) {
      ctx.addIssue({
        code: 'custom',
        path: ['actors'],
        message: 'Use two distinct actor labels.',
      });
    }
    const keys = Object.keys(spec.initialState);
    if (keys.length < 1 || keys.length > 8) {
      ctx.addIssue({
        code: 'custom',
        path: ['initialState'],
        message: 'Provide between 1 and 8 initial state entries.',
      });
    }
    if (new Set(spec.schedules.map((s) => s.id)).size !== spec.schedules.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['schedules'],
        message: 'Use distinct schedule identifiers.',
      });
    }
  });
export type InterleavingDiagram = z.infer<typeof interleavingDiagramSchema>;

export type InterleavingTraceStep = {
  index: number;
  actor: 0 | 1;
  actorLabel: string;
  action: string;
  stateChanges: Record<string, string>;
  changedKeys: string[];
  before: Record<string, string>;
  after: Record<string, string>;
  anomaly?: string;
};

export function evaluateInterleaving(spec: InterleavingDiagram, scheduleId?: string) {
  const schedule = spec.schedules.find((s) => s.id === scheduleId) ?? spec.schedules[0]!;
  let current: Record<string, string> = { ...spec.initialState };
  const steps: InterleavingTraceStep[] = [];
  const anomalies: { stepIndex: number; text: string }[] = [];

  for (let i = 0; i < schedule.steps.length; i++) {
    const step = schedule.steps[i]!;
    const before = { ...current };
    const after = { ...current, ...step.stateChanges };
    const changedKeys = Object.keys(step.stateChanges).filter((key) => before[key] !== after[key]);
    if (step.anomaly) {
      anomalies.push({ stepIndex: i, text: step.anomaly });
    }
    steps.push({
      index: i,
      actor: step.actor,
      actorLabel: spec.actors[step.actor],
      action: step.action,
      stateChanges: step.stateChanges,
      changedKeys,
      before,
      after,
      anomaly: step.anomaly,
    });
    current = after;
  }

  return {
    schedule,
    initialState: { ...spec.initialState },
    steps,
    finalState: current,
    anomalies,
  };
}

const budgetControlSchema = z.strictObject({
  id: simId,
  label: simLabel,
  unit: simUnit.optional(),
  min: z.number().finite(),
  max: z.number().finite(),
  step: z.number().finite().positive(),
  defaultValue: z.number().finite(),
});

const budgetFormulaSchema = z.strictObject({
  op: z.enum(['linear', 'clamp', 'ratio']),
  base: z.number().finite(),
  terms: z
    .array(
      z.strictObject({
        controlId: simId,
        weight: z.number().finite(),
      }),
    )
    .max(6),
  min: z.number().finite().optional(),
  max: z.number().finite().optional(),
});

const budgetMetricSchema = z.strictObject({
  id: simId,
  label: simLabel,
  unit: simUnit.optional(),
  formula: budgetFormulaSchema,
  threshold: z
    .strictObject({
      warnAbove: z.number().finite().optional(),
      warnBelow: z.number().finite().optional(),
    })
    .optional(),
});

export const budgetSimDiagramSchema = z
  .strictObject({
    kind: z.literal('budget_sim'),
    title: simTitle,
    controls: z.array(budgetControlSchema).min(1).max(6),
    metrics: z.array(budgetMetricSchema).min(1).max(6),
    takeaway: z.string().trim().min(1).max(480),
    caption: z.string().trim().max(480).default(''),
  })
  .superRefine((spec, ctx) => {
    const controlIds = new Set<string>();
    spec.controls.forEach((control, i) => {
      if (controlIds.has(control.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['controls', i, 'id'],
          message: 'Use distinct control identifiers.',
        });
      }
      controlIds.add(control.id);
      if (control.min >= control.max) {
        ctx.addIssue({
          code: 'custom',
          path: ['controls', i],
          message: 'Control min must be less than max.',
        });
      }
      if (control.defaultValue < control.min || control.defaultValue > control.max) {
        ctx.addIssue({
          code: 'custom',
          path: ['controls', i, 'defaultValue'],
          message: 'Control defaultValue must be within [min, max].',
        });
      }
    });

    const metricIds = new Set<string>();
    spec.metrics.forEach((metric, i) => {
      if (metricIds.has(metric.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['metrics', i, 'id'],
          message: 'Use distinct metric identifiers.',
        });
      }
      metricIds.add(metric.id);
      if (
        metric.formula.min !== undefined &&
        metric.formula.max !== undefined &&
        metric.formula.min > metric.formula.max
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['metrics', i, 'formula'],
          message: 'Formula min must not exceed max.',
        });
      }
      metric.formula.terms.forEach((term, j) => {
        if (!controlIds.has(term.controlId)) {
          ctx.addIssue({
            code: 'custom',
            path: ['metrics', i, 'formula', 'terms', j, 'controlId'],
            message: 'Reference a declared control identifier.',
          });
        }
      });
    });
  });
export type BudgetSimDiagram = z.infer<typeof budgetSimDiagramSchema>;

export function budgetSimDefaults(spec: BudgetSimDiagram): Record<string, number> {
  return Object.fromEntries(spec.controls.map((c) => [c.id, c.defaultValue]));
}

function clampValue(value: number, min?: number, max?: number) {
  let result = value;
  if (min !== undefined) result = Math.max(min, result);
  if (max !== undefined) result = Math.min(max, result);
  return result;
}

export type EvaluatedBudgetMetric = {
  id: string;
  label: string;
  unit?: string;
  value: number;
  status: 'ok' | 'warn';
  warnDirection?: 'above' | 'below';
};

export function evaluateBudgetSim(
  spec: BudgetSimDiagram,
  values: Record<string, number>,
): EvaluatedBudgetMetric[] {
  const defaults = budgetSimDefaults(spec);
  const readControl = (id: string) => {
    const raw = values[id];
    return typeof raw === 'number' && Number.isFinite(raw) ? raw : (defaults[id] ?? 0);
  };

  return spec.metrics.map((metric) => {
    const { op, base, terms, min, max } = metric.formula;
    let rawValue: number;

    if (op === 'linear' || op === 'clamp') {
      const sum = terms.reduce(
        (acc, term) => acc + term.weight * readControl(term.controlId),
        base,
      );
      rawValue = op === 'clamp' ? clampValue(sum, min, max) : sum;
    } else {
      // Deterministic ratio:
      // - 0 terms: base
      // - 1 term: base / (weight * value)
      // - 2+ terms: (base + term[0]) / sum(term[1..])
      if (terms.length === 0) {
        rawValue = clampValue(base, min, max);
      } else if (terms.length === 1) {
        const denom = terms[0]!.weight * readControl(terms[0]!.controlId);
        rawValue =
          denom === 0 ? clampValue(max ?? 0, min, max) : clampValue(base / denom, min, max);
      } else {
        const numerator = base + terms[0]!.weight * readControl(terms[0]!.controlId);
        const denominator = terms
          .slice(1)
          .reduce((acc, term) => acc + term.weight * readControl(term.controlId), 0);
        rawValue =
          denominator === 0
            ? clampValue(max ?? 0, min, max)
            : clampValue(numerator / denominator, min, max);
      }
    }

    const value = Number.isFinite(rawValue) ? Math.round(rawValue * 100) / 100 : 0;
    const warnAbove = metric.threshold?.warnAbove;
    const warnBelow = metric.threshold?.warnBelow;
    let status: 'ok' | 'warn' = 'ok';
    let warnDirection: 'above' | 'below' | undefined;

    if (warnAbove !== undefined && value > warnAbove) {
      status = 'warn';
      warnDirection = 'above';
    } else if (warnBelow !== undefined && value < warnBelow) {
      status = 'warn';
      warnDirection = 'below';
    }

    return {
      id: metric.id,
      label: metric.label,
      unit: metric.unit,
      value,
      status,
      warnDirection,
    };
  });
}

const pipelineStageSchema = z.strictObject({
  id: simId,
  label: simLabel,
  role: z.string().trim().min(1).max(120),
});

const pipelineHopSchema = z.strictObject({
  stageId: simId,
  status: z.enum(['ok', 'mutated', 'dropped', 'timeout']),
  input: z.string().trim().min(1).max(240),
  output: z.string().trim().min(1).max(240),
});

const pipelineScenarioSchema = z.strictObject({
  id: simId,
  label: z.string().trim().min(1).max(80),
  symptom: z.string().trim().min(1).max(320),
  culpritStageId: simId,
  diagnosis: z.string().trim().min(1).max(480),
  hops: z.array(pipelineHopSchema).min(1).max(8),
});

export const pipelineProbeDiagramSchema = z
  .strictObject({
    kind: z.literal('pipeline_probe'),
    title: simTitle,
    stages: z.array(pipelineStageSchema).min(2).max(8),
    scenarios: z.array(pipelineScenarioSchema).min(1).max(4),
    caption: z.string().trim().max(480).default(''),
  })
  .superRefine((spec, ctx) => {
    const stageIds = new Set(spec.stages.map((s) => s.id));
    if (stageIds.size !== spec.stages.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['stages'],
        message: 'Use distinct stage identifiers.',
      });
    }
    const scenarioIds = new Set<string>();
    spec.scenarios.forEach((scenario, i) => {
      if (scenarioIds.has(scenario.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['scenarios', i, 'id'],
          message: 'Use distinct scenario identifiers.',
        });
      }
      scenarioIds.add(scenario.id);
      if (!stageIds.has(scenario.culpritStageId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['scenarios', i, 'culpritStageId'],
          message: 'Culprit stage must reference a declared stage.',
        });
      }
      scenario.hops.forEach((hop, j) => {
        if (!stageIds.has(hop.stageId)) {
          ctx.addIssue({
            code: 'custom',
            path: ['scenarios', i, 'hops', j, 'stageId'],
            message: 'Hop stage must reference a declared stage.',
          });
        }
      });
    });
  });
export type PipelineProbeDiagram = z.infer<typeof pipelineProbeDiagramSchema>;

export function evaluatePipelineProbeGuess(
  scenario: PipelineProbeDiagram['scenarios'][number],
  guessedStageId: string,
) {
  return {
    correct: scenario.culpritStageId === guessedStageId,
    culpritStageId: scenario.culpritStageId,
    diagnosis: scenario.diagnosis,
  };
}

export type V2SimulatorDiagram = InterleavingDiagram | BudgetSimDiagram | PipelineProbeDiagram;

/**
 * Deterministic coherence check run right after LLM composition (zero cost):
 * flags dead sliders, non-finite math, no-op traces, or culprit hops mistakenly marked "ok".
 */
export function checkV2DiagramCoherence(diagram: V2SimulatorDiagram): string[] {
  const issues: string[] = [];

  if (diagram.kind === 'budget_sim') {
    const defaults = budgetSimDefaults(diagram);
    const defaultMetrics = evaluateBudgetSim(diagram, defaults);
    for (const metric of defaultMetrics) {
      if (!Number.isFinite(metric.value)) {
        issues.push(`预算沙盘指标「${metric.label}」在默认参数下计算结果非有限数。`);
      }
    }
    const allMin = Object.fromEntries(diagram.controls.map((c) => [c.id, c.min]));
    const allMax = Object.fromEntries(diagram.controls.map((c) => [c.id, c.max]));
    const minMetrics = evaluateBudgetSim(diagram, allMin);
    const maxMetrics = evaluateBudgetSim(diagram, allMax);
    let anyChanges = false;
    for (let i = 0; i < defaultMetrics.length; i++) {
      if (
        minMetrics[i]!.value !== defaultMetrics[i]!.value ||
        maxMetrics[i]!.value !== defaultMetrics[i]!.value
      ) {
        anyChanges = true;
        break;
      }
    }
    if (!anyChanges) {
      issues.push('预算沙盘拖动全部滑块后所有指标均无变化，请检查公式权重与截断上下限。');
    }
    const allWarnAtDefault =
      defaultMetrics.length > 0 && defaultMetrics.every((m) => m.status === 'warn');
    if (allWarnAtDefault) {
      issues.push('预算沙盘在默认基准参数下所有指标全部处于预警状态，请调整默认值或预警阈值。');
    }
  } else if (diagram.kind === 'interleaving') {
    const hasAnyChange = diagram.schedules.some((schedule) =>
      evaluateInterleaving(diagram, schedule.id).steps.some((step) => step.changedKeys.length > 0),
    );
    if (!hasAnyChange) {
      issues.push('交错推演的所有步骤均未改变状态字段，请确保 stateChanges 反映真实状态变迁。');
    }
    const hasAnomaly = diagram.schedules.some((schedule) =>
      schedule.steps.some((step) => Boolean(step.anomaly)),
    );
    if (!hasAnomaly) {
      issues.push('交错推演缺少任何 anomaly 异常标注，请至少在一条风险顺序中标明触发的问题。');
    }
  } else if (diagram.kind === 'pipeline_probe') {
    for (const scenario of diagram.scenarios) {
      const culpritHop = scenario.hops.find((hop) => hop.stageId === scenario.culpritStageId);
      if (!culpritHop) {
        issues.push(
          `排障场景「${scenario.label}」的 culpritStageId「${scenario.culpritStageId}」未出现在 hops 中。`,
        );
      } else if (culpritHop.status === 'ok') {
        issues.push(
          `排障场景「${scenario.label}」的故障环节「${scenario.culpritStageId}」状态被标为 ok，应为 dropped/mutated/timeout。`,
        );
      }
    }
  }

  return issues;
}
