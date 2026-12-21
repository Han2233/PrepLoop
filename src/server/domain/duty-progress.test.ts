import { expect, it } from 'vitest';
import { dutyProgress } from './duty-progress';

it('counts core duties once and keeps missing, unpracticed and unsupported duties visible', () => {
  const core = ['校对报价', ' 检查库存 ', '检查库存', '办理交接', '安排运输'];
  const tasks = [
    { duty: '检查库存', independent: true, verified: true },
    { duty: '检查库存', independent: false, verified: false },
    { duty: '校对报价', independent: true, verified: false },
    { duty: '安排运输', independent: false, verified: false },
    { duty: '加分题', independent: true, verified: true },
  ];
  expect(dutyProgress(core, tasks)).toEqual([
    { title: '校对报价', status: 'needs_evidence' },
    { title: '检查库存', status: 'confirmed' },
    { title: '办理交接', status: 'missing' },
    { title: '安排运输', status: 'unpracticed' },
  ]);
});

it('does not credit a positive observation without an independent answer', () => {
  expect(
    dutyProgress(['办理交接'], [{ duty: '办理交接', independent: false, verified: true }]),
  ).toEqual([{ title: '办理交接', status: 'unpracticed' }]);
});
