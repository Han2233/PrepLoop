import { expect, it } from 'vitest';
import { diagramSchema } from './lesson';
import {
  capacityMaximum,
  capacityTrace,
  eventTrace,
  type CapacityDiagram,
  type EventOrderDiagram,
} from './interactive-lesson';

const capacity: CapacityDiagram = {
  kind: 'capacity',
  unit: '份',
  period: '班次',
  arrivals: [6, 1, 3],
  capacity: 2,
  queueLimit: 2,
  caption: '试着改变每班处理量。',
};
const order: EventOrderDiagram = {
  kind: 'event_order',
  slots: [
    { id: 'source', label: '登记表', initial: '周一' },
    { id: 'copy', label: '通知稿', initial: '待填' },
  ],
  events: [
    { op: 'set', label: '改登记表', target: 'source', value: '周五' },
    { op: 'copy', label: '抄到通知稿', target: 'copy', source: 'source' },
  ],
  caption: '交换两步，比较稿里的日期。',
};
it('serves previous waiting work with new arrivals and counts only end-of-period overflow as rejected', () => {
  expect(diagramSchema.safeParse(capacity).success).toBe(true);
  expect(capacityTrace(capacity, 2)).toEqual([
    { served: 2, waiting: 2, rejected: 2 },
    { served: 2, waiting: 1, rejected: 0 },
    { served: 2, waiting: 2, rejected: 0 },
  ]);
  expect(capacityTrace({ ...capacity, queueLimit: 0 }, 0).map((r) => r.rejected)).toEqual([
    6, 1, 3,
  ]);
  expect(capacityTrace(capacity, 6).at(-1)).toEqual({ served: 3, waiting: 0, rejected: 0 });
  expect(capacityMaximum({ ...capacity, referenceCapacity: 8 })).toBe(8);
  expect(diagramSchema.safeParse({ ...capacity, arrivals: [1, -1] }).success).toBe(false);
  expect(diagramSchema.safeParse({ ...capacity, arrivals: [0, 0] }).success).toBe(false);
});
it('replays each order from the same initial state, copying the value available at that instant', () => {
  expect(diagramSchema.safeParse(order).success).toBe(true);
  expect(eventTrace(order, false)).toEqual([
    ['周一', '待填'],
    ['周五', '待填'],
    ['周五', '周五'],
  ]);
  expect(eventTrace(order, true)).toEqual([
    ['周一', '待填'],
    ['周一', '周一'],
    ['周五', '周一'],
  ]);
  expect(
    diagramSchema.safeParse({
      ...order,
      events: [order.events[0], { ...order.events[1], source: 'absent' }],
    }).success,
  ).toBe(false);
  expect(
    diagramSchema.safeParse({
      ...order,
      events: [{ ...order.events[0], value: '周一' }, order.events[1]],
    }).success,
  ).toBe(false);
  expect(
    diagramSchema.safeParse({
      ...order,
      events: [order.events[0], { ...order.events[1], op: 'execute' }],
    }).success,
  ).toBe(false);
});
