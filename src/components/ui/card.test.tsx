import { renderToStaticMarkup as render } from 'react-dom/server';
import { expect, it } from 'vitest';
import { Card } from './card';

it('floats default cards on the page ground and keeps caller classes', () => {
  const html = render(<Card className="grid gap-3">内容</Card>);
  expect(html).toContain('data-variant="default"');
  expect(html).toContain('shadow-card');
  expect(html).toContain('grid gap-3');
});

it('marks the raised block with the gradient surface and the inset block with the muted ground', () => {
  const raised = render(<Card variant="raised">下一步</Card>);
  expect(raised).toContain('bg-raised');
  expect(raised).toContain('shadow-raised');
  expect(raised).not.toContain('shadow-card');
  const inset = render(<Card variant="inset">原话</Card>);
  expect(inset).toContain('bg-muted');
  expect(inset).not.toContain('shadow-');
});
