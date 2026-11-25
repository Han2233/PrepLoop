import { renderToStaticMarkup as render } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { MapSection, MapTopic } from '@/lib/skill-map-view';
import { SkillArea } from './skill-area';

const topic = (id: string, status: MapTopic['status'], at: Date | null = null): MapTopic => ({
  id,
  title: id === 'cache.a' ? '删除失败的补偿' : '缓存击穿',
  status,
  source: at ? '复盘反馈' : '岗位知识点',
  at,
});
const all = [
  topic('cache.a', 'demonstrated', new Date('2026-11-23T02:00:00Z')),
  topic('cache.b', 'gap_found'),
];

it('summarizes an area’s progress over all its skills and numbers route areas', () => {
  const section: MapSection = { id: 'route-1', title: '缓存一致性', all, shown: all, open: true };
  const html = render(<SkillArea section={section} index={1} projectId="p1" selected="cache.b" />);
  expect(html).toMatch(/^<details open=""/);
  expect(html).toContain('缓存一致性');
  expect(html).toContain('1 / 2 项已展现或已复测');
  expect(html).toContain('aria-label="删除失败的补偿：已展现，缓存击穿：发现缺口"');
  expect(html).toContain('11 月 23 日 · 复盘反馈');
  expect(html).toContain('>1</span>');
  expect(html).toContain('href="/projects/p1/skills?skill=cache.b#skill-record"');
  expect(html).toMatch(/aria-current="true"[^>]*>.*缓存击穿/);
});

it('keeps folded areas closed and says how many skills a filter leaves', () => {
  const section: MapSection = {
    id: 'cache',
    title: '缓存',
    all,
    shown: [all[1]!],
    open: false,
  };
  const html = render(<SkillArea section={section} projectId="p1" status="gap_found" />);
  expect(html).toMatch(/^<details class=/);
  expect(html).toContain('1 / 2 项已展现或已复测 · 筛选后显示 1 项');
  expect(html).toContain(
    'href="/projects/p1/skills?status=gap_found&amp;skill=cache.b#skill-record"',
  );
  expect(html).not.toContain('删除失败的补偿</h4>');
});
