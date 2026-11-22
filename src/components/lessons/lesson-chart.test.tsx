import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { Lesson } from '@/lib/lesson';
import { LessonChart } from './lesson-chart';

const diagram: Extract<NonNullable<Lesson['steps'][number]['diagram']>, { kind: 'chart' }> = {
  kind: 'chart',
  chartType: 'bar',
  xLabel: '上线阶段',
  yLabel: '人均用时差',
  unit: '分钟',
  categories: ['试运行', '全量开放'],
  series: [
    { name: '主流程', values: [-4, 6] },
    { name: '备用流程', values: [2, -1] },
  ],
  caption: '两种流程的用时变化',
};
function bars(html: string) {
  return Array.from(
    html.matchAll(
      /<title>[^<]+<\/title><rect x="([^"]+)" y="([^"]+)" width="[^"]+" height="([^"]+)"/g,
    ),
    (m) => ({ x: parseFloat(m[1]!), y: Number(m[2]), height: Number(m[3]) }),
  );
}

it('groups bars by category on one zero baseline while preserving each signed value in the table', () => {
  const html = renderToStaticMarkup(<LessonChart diagram={diagram} />);
  const marks = bars(html);
  expect(marks).toHaveLength(4);
  const [negative, positive, otherPositive, otherNegative] = marks;
  expect(negative!.y).toBeCloseTo(positive!.y + positive!.height);
  expect(negative!.y).toBeCloseTo(otherPositive!.y + otherPositive!.height);
  expect(otherNegative!.y).toBeCloseTo(negative!.y);
  expect(negative!.x).toBeLessThan(otherPositive!.x);
  expect(otherPositive!.x).toBeLessThan(positive!.x);
  expect(negative!.height / otherNegative!.height).toBeCloseTo(4);
  expect(html).toContain('patternUnits="userSpaceOnUse"');
  expect(html).toContain('查看图表数据');
  expect(html).toMatch(/<td[^>]*>-4<\/td>/);
});

it('plots every series on the same line axes using distinct dashes and visible point markers', () => {
  const html = renderToStaticMarkup(
    <LessonChart
      diagram={{
        ...diagram,
        chartType: 'line',
        series: [
          { name: '现场观察', values: [2, 5] },
          { name: '报表记录', values: [8, 5] },
        ],
      }}
    />,
  );
  const paths = Array.from(html.matchAll(/<polyline points="([^"]+)"/g), (m) => m[1]!.split(' '));
  expect(paths).toHaveLength(2);
  expect(paths[0]![1]).toBe(paths[1]![1]);
  expect(Number(paths[0]![0]!.split(',')[1])).toBeGreaterThan(Number(paths[1]![0]!.split(',')[1]));
  expect(html).toContain('stroke-dasharray="7 4"');
  expect(html).toContain('<circle');
  expect(html).toContain('报表记录（分钟）');
});

it('keeps an eight-period line and its starting point together on a narrow screen', () => {
  const categories = Array.from({ length: 9 }, (_, index) => String(index));
  const html = renderToStaticMarkup(
    <LessonChart
      diagram={{
        ...diagram,
        chartType: 'line',
        categories,
        series: [{ name: '每期等待', values: categories.map(Number) }],
      }}
    />,
  );
  const pixels = Number(html.match(/min-width:(\d+)px/)?.[1]);
  expect(pixels).toBeGreaterThan(0);
  expect(pixels).toBeLessThanOrEqual(284);
});

it('shows all-zero series without artificial nonzero bars and keeps long category labels readable', () => {
  const long = '第一次进仓验货后还需人工复查的订单';
  const html = renderToStaticMarkup(
    <LessonChart
      diagram={{
        ...diagram,
        categories: [long, '次日'],
        series: [{ name: '取消次数', values: [0, 0] }],
      }}
    />,
  );
  expect(bars(html).map((m) => m.height)).toEqual([0, 0]);
  expect(html).not.toMatch(/NaN|Infinity/);
  expect(html).toContain('overflow-x-auto');
  expect(html).toContain(long);
  expect((html.match(/<tspan/g) ?? []).length).toBeGreaterThan(2);
});
