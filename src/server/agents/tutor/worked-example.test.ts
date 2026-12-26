import { expect, it } from 'vitest';
import { exampleReadings, workedExample } from './worked-example';
it('computes shared readings independently and never invents a quotient for a zero denominator', () => {
  const input = {
    facts: '课堂示意',
    conclusion: '比较两组记录。',
    calculations: [
      { label: '占比', left: 1, operation: 'percent', right: 4 },
      { label: '空组', left: 0, operation: 'divide', right: 0 },
      { label: '和', left: 0.1, operation: 'add', right: 0.2 },
    ],
  };
  expect(exampleReadings(workedExample.parse(input)).map((r) => r.value)).toEqual([25, null, 0.3]);
  expect(
    workedExample.safeParse({ ...input, calculations: [{ ...input.calculations[0], value: 100 }] })
      .success,
  ).toBe(false);
});
it('preserves a small change on a large base and never renders a recurring fraction as exact', () => {
  const data = workedExample.parse({
    facts: '课堂示意',
    conclusion: '观察差异。',
    calculations: [
      { label: '小变化', left: 1e12, operation: 'add', right: 1 },
      { label: '比例', left: 1, operation: 'divide', right: 3 },
      { label: '百分比', left: 1, operation: 'percent', right: 6 },
      { label: '负值', left: 0.1, operation: 'subtract', right: 0.3 },
    ],
  });
  expect(exampleReadings(data).map((r) => r.value)).toEqual([1000000000001, '1/3', '50/3', -0.2]);
});
