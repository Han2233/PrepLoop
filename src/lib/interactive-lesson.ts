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
