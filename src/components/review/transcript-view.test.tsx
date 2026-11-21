import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { MarkedAnswer } from './transcript-view';

it('highlights exactly the archived UTF-16 range even when the quote appears twice', () => {
  const text = '甲😀乙，然后甲😀乙。';
  const charStart = text.lastIndexOf('😀乙'),
    quote = '😀乙';
  const span = {
    revisionId: 'rev',
    utteranceId: 'u',
    charStart,
    charEnd: charStart + quote.length,
    quote,
  };
  const html = renderToStaticMarkup(<MarkedAnswer text={text} span={span} />);
  expect(html).toMatch(/甲😀乙，然后甲<mark[^>]*>😀乙<\/mark>。/);
  expect(
    renderToStaticMarkup(<MarkedAnswer text={text} span={{ ...span, quote: '不存在' }} />),
  ).toBe(text);
});
