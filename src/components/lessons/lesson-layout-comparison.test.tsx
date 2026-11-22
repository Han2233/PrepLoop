import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { diagramSchema } from '@/lib/lesson';
import { LessonLayoutComparison } from './lesson-layout-comparison';

describe('the two visual treatments of one message', () => {
  it('keeps every text identical across both samples and renders their chosen hierarchy', () => {
    const diagram = diagramSchema.parse({
      kind: 'layout_comparison',
      caption: '比较两版的主要信息。',
      items: [
        { id: 'time', text: '周三开放' },
        { id: 'place', text: '大厅入口' },
      ],
      variants: [
        {
          title: '日期优先',
          order: ['time', 'place'],
          emphasis: 'time',
          emphasisStyle: 'size',
          layout: 'stack',
        },
        {
          title: '位置优先',
          order: ['place', 'time'],
          emphasis: 'place',
          emphasisStyle: 'contrast',
          layout: 'sidebar',
        },
      ],
    });
    if (diagram.kind !== 'layout_comparison') throw new Error('Expected paired layouts');
    const html = renderToStaticMarkup(<LessonLayoutComparison diagram={diagram} />);
    const [first, second] = html.split('</section>');
    expect(first).toMatch(/text-heading[^>]*>周三开放<\/p>.*>大厅入口</);
    expect(second).toMatch(/bg-foreground[^>]*>大厅入口<\/p>.*>周三开放</);
    for (const { text } of diagram.items) expect(html.split(text)).toHaveLength(3);
  });
});
