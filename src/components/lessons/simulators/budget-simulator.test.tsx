import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { BudgetSimDiagram } from '@/lib/interactive-lesson';
import { BudgetSimulator } from './budget-simulator';

const spec: BudgetSimDiagram = {
  kind: 'budget_sim',
  title: '人力投入与交付周期权衡',
  controls: [
    { id: 'people', label: '投入人数', unit: '人', min: 1, max: 10, step: 1, defaultValue: 4 },
    { id: 'scope', label: '需求项数', unit: '项', min: 2, max: 20, step: 2, defaultValue: 8 },
  ],
  metrics: [
    {
      id: 'weeks',
      label: '预计周期',
      unit: '周',
      formula: {
        op: 'ratio',
        base: 0,
        terms: [
          { controlId: 'scope', weight: 1 },
          { controlId: 'people', weight: 1 },
        ],
      },
      threshold: { warnAbove: 4 },
    },
    {
      id: 'sync_cost',
      label: '沟通开销',
      unit: '%',
      formula: {
        op: 'clamp',
        base: 5,
        terms: [{ controlId: 'people', weight: 8 }],
        min: 0,
        max: 100,
      },
      threshold: { warnAbove: 30 },
    },
  ],
  takeaway: '盲目加人会迅速抬高沟通开销，优先收窄范围往往更有效。',
  caption: '',
};

it('renders sliders, evaluated metrics, threshold badges, and takeaway', () => {
  const html = renderToStaticMarkup(<BudgetSimulator diagram={spec} />);
  expect(html).toContain('人力投入与交付周期权衡');
  expect(html).toContain('投入人数');
  expect(html).toContain('需求项数');
  expect(html).toContain('预计周期');
  expect(html).toContain('正常范围');
  expect(html).toContain('偏高预警');
  expect(html).toContain('37');
  expect(html).toContain(spec.takeaway);
});
