import Link from 'next/link';
import { renderToStaticMarkup as render } from 'react-dom/server';
import { expect, it } from 'vitest';
import { skillStatusSchema } from '@/lib/review-status';
import { cn } from '@/lib/utils';
import { SkillStatusBadge, SkillStatusIcon } from '../skills/skill-status-badge';
import { Button } from '../ui/button';
import { EvidenceHighlight } from './evidence-highlight';
import { IssueTypeBadge } from './issue-type-badge';
import { VerdictLabel } from './verdict-label';

it('identifies every skill state with text and an icon and names standalone icons', () => {
  const names = ['待验证', '已展现', '发现缺口', '补强待复测', '已复测'];
  for (const [i, status] of skillStatusSchema.options.entries()) {
    const html = render(<SkillStatusBadge status={status} />);
    expect(html).toContain(names[i]);
    expect(html).toContain('<svg');
    expect(render(<SkillStatusIcon status={status} />)).toContain('aria-label="' + names[i] + '"');
  }
});
it('neutralizes uncertain evidence, exposes selected text and hides withdrawn verdicts by default', () => {
  const uncertain = render(<IssueTypeBadge type="knowledge_gap" verdict="insufficient_evidence" />);
  expect(uncertain).toContain('text-issue-context');
  expect(uncertain).not.toContain('text-issue-knowledge');
  expect(render(<VerdictLabel verdict="insufficient_evidence" />)).toContain(
    '信息不足 · 不作负面判断',
  );
  expect(render(<VerdictLabel verdict="withdraw" />)).toBe('');
  expect(render(<VerdictLabel verdict="withdraw" showWithdrawn />)).toContain('已撤回');
  const mark = render(
    <EvidenceHighlight active verdict="insufficient_evidence">
      原话示例
    </EvidenceHighlight>,
  );
  expect(mark).toContain('bg-highlight-neutral-active');
  expect(mark).toContain('ring-highlight-ring');
  expect(mark).not.toContain('bg-highlight-active');
});
it('keeps semantic font-size, text color and button shape independent', () => {
  expect(cn('text-body text-foreground rounded-item', 'text-meta rounded-card')).toBe(
    'text-foreground text-meta rounded-card',
  );
  const button = render(
    <Button variant="soft" asChild>
      <Link href="/projects">查看项目</Link>
    </Button>,
  );
  expect(button).toMatch(/^<a /);
  expect(button).toContain('rounded-full');
  expect(button).toContain('text-meta');
  expect(button).toContain('text-primary-soft-foreground');
});
