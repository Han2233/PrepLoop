import { describe, expect, it } from 'vitest';
import { skillMapPath, skillMapSections, type MapArea, type MapTopic } from './skill-map-view';

const topic = (id: string, status: MapTopic['status'] = 'unverified'): MapTopic => ({
  id,
  title: id,
  status,
  source: '岗位知识点',
  at: null,
});
const areas: MapArea[] = [
  { id: 'cache', title: '缓存', topics: [topic('cache.a', 'gap_found'), topic('cache.b')] },
  { id: 'db', title: '数据库', topics: [topic('db.a'), topic('db.b', 'demonstrated')] },
  { id: 'mq', title: '消息队列', topics: [topic('mq.a')] },
  { id: 'practice1', title: '路线方向', topics: [topic('own.1')] },
];
const route = [
  { title: '先补缓存', skillIds: ['cache.a', 'own.1'] },
  { title: '再看事务', skillIds: ['db.b', 'missing.skill', 'cache.a'] },
];

describe('skillMapSections', () => {
  it('puts route skills first in route order and folds the remaining areas', () => {
    const { route: first, rest } = skillMapSections(areas, route, {});
    expect(first?.map((s) => [s.title, s.all.map((t) => t.id), s.open])).toEqual([
      ['先补缓存', ['cache.a', 'own.1'], true],
      ['再看事务', ['db.b'], true],
    ]);
    // Route skills leave their catalog area; an area left empty disappears.
    expect(rest.map((s) => [s.title, s.all.map((t) => t.id), s.open])).toEqual([
      ['缓存', ['cache.b'], false],
      ['数据库', ['db.a'], false],
      ['消息队列', ['mq.a'], false],
    ]);
  });
  it('opens the area holding the selected skill and every area while filtering', () => {
    const selected = skillMapSections(areas, route, { skill: 'mq.a' }).rest;
    expect(selected.map((s) => s.open)).toEqual([false, false, true]);
    const filtered = skillMapSections(areas, route, { status: 'unverified' });
    expect(filtered.rest.every((s) => s.open)).toBe(true);
    // Progress still counts the whole area; only the tiles follow the filter.
    expect(filtered.route?.map((s) => [s.all.length, s.shown.map((t) => t.id)])).toEqual([
      [2, ['own.1']],
      [1, []],
    ]);
  });
  it('shows every area open when the project has no route', () => {
    const { route: none, rest } = skillMapSections(areas, null, {});
    expect(none).toBeNull();
    expect(rest).toHaveLength(4);
    expect(rest.every((s) => s.open)).toBe(true);
  });
});

describe('skillMapPath', () => {
  it('keeps the filter and the selected skill in the address', () => {
    expect(skillMapPath('p1')).toBe('/projects/p1/skills');
    expect(skillMapPath('p1', 'gap_found')).toBe('/projects/p1/skills?status=gap_found');
    expect(skillMapPath('p1', 'gap_found', 'cache.a')).toBe(
      '/projects/p1/skills?status=gap_found&skill=cache.a#skill-record',
    );
  });
});
