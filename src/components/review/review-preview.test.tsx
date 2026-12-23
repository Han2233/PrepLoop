import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { ReviewPreview } from './review-preview';

test('show the lead verified claim, original answer and action without extra clicks', () => {
  const item = {
    id: 'a',
    question: '如何判断？',
    claim: '信息不充分',
    quote: '<原话>',
    clarification: null,
    suggestion: '补充当时的对照数据',
  };
  const html = renderToStaticMarkup(
    <ReviewPreview
      preview={{ checked: 2, total: 4, items: [item, { ...item, id: 'b', suggestion: null }] }}
    />,
  );
  expect(html).toContain('补充当时的对照数据');
  expect(html).toContain('&lt;原话&gt;');
  expect(html.match(/<details[^>]* open/g)).toHaveLength(1);
  expect(renderToStaticMarkup(<ReviewPreview preview={null} />)).toBe('');
});
