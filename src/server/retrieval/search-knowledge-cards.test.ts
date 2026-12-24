import { join } from 'node:path';
import { expect, it } from 'vitest';
import { parseKnowledgeCard } from '../content/knowledge-card';
import { lessonRetrievalSnapshotSchema, retrievalSnapshotSchema } from './retrieval-snapshot';
import {
  findPublicLessonSources,
  retrievePassages,
  searchKnowledgeCards,
  tokenize,
} from './search-knowledge-cards';

const tag = 'backend.database.isolation';
function card(id: string, skill: string, body: string) {
  return parseKnowledgeCard(
    [
      '---',
      'id: ' + id,
      'version: 1',
      'title: 示例',
      'skills: [' + skill + ']',
      'sourceTitle: Example',
      'sourceUrl: https://example.org/notes',
      'sourceVersion: v1',
      'retrievedAt: 2026-11-20',
      '---',
      body,
    ].join('\n'),
  );
}
const sample = card('card.backend.terms', tag, 'cache CACHE\n\ncache ttl ttl ttl\n\nbuffer');

it('normalizes full-width Latin words and segments contiguous Han code points into overlapping bigrams', () => {
  expect(tokenize('Ｃａｃｈｅ-42 重复读，事务！锁 𠀀汉')).toEqual([
    'cache',
    '42',
    '重复',
    '复读',
    '事务',
    '锁',
    '𠀀汉',
  ]);
  expect(tokenize('读。写 / ---')).toEqual(['读', '写']);
});

it('uses BM25 passage-level document frequency, term frequency and average document length', () => {
  const hits = searchKnowledgeCards('backend', [sample], { query: 'cache cache' }).hits;
  const idf = Math.log(1 + 1.5 / 2.5);
  const score = (tf: number, length: number) =>
    (idf * tf * 2.2) / (tf + 1.2 * (0.25 + (0.75 * length) / (7 / 3)));
  expect(hits.map((hit) => hit.passageId)).toEqual([
    'card.backend.terms#p1',
    'card.backend.terms#p2',
  ]);
  expect(hits[0]?.score).toBeCloseTo(score(2, 2), 12);
  expect(hits[1]?.score).toBeCloseTo(score(1, 4), 12);
});

it('filters by role and any selected skill before scoring and limits only after ranking', () => {
  const other = card('card.backend.network', 'backend.network.transport', 'cache');
  const foreign = card('card.ai_app.ranking', 'ai_app.rag.rerank', 'cache');
  const pool = [foreign, other, sample];
  const query = { query: 'cache', skillIds: [tag], limit: 1 };
  expect(searchKnowledgeCards('backend', pool, query)).toEqual(
    searchKnowledgeCards('backend', [sample], query),
  );
  const union = searchKnowledgeCards('backend', pool, {
    query: 'cache',
    skillIds: [tag, 'backend.network.transport'],
  });
  expect(new Set(union.hits.map((hit) => hit.cardId))).toEqual(new Set([sample.id, other.id]));
  expect(searchKnowledgeCards('backend', pool, { query: 'cache' }).hits).toEqual(union.hits);
  expect(searchKnowledgeCards('ai_app', pool, { query: 'cache', skillIds: [tag] }).hits).toEqual(
    [],
  );
});

it('returns reproducible JSON, including ID-ordered ties and canonical skill filters', () => {
  const first = card('card.backend.a', tag, '相同段落');
  const last = card('card.backend.z', tag, '相同段落');
  const query = { query: ' 相同 ', skillIds: [tag, 'backend.network.transport', tag] };
  const one = searchKnowledgeCards('backend', [last, first], query);
  const two = searchKnowledgeCards('backend', [first, last], {
    ...query,
    skillIds: [...query.skillIds].reverse(),
  });
  expect(JSON.stringify(one)).toBe(JSON.stringify(two));
  expect(one.hits.map((hit) => hit.passageId)).toEqual(['card.backend.a#p1', 'card.backend.z#p1']);
  expect(one.hits[0]?.score).toBe(one.hits[1]?.score);
  expect(one.skillIds).toEqual([tag, 'backend.network.transport']);
});

it('returns empty results for empty inputs, no lexical match, no eligible skill or a zero limit', () => {
  for (const query of [
    { query: '  ' },
    { query: '?!' },
    { query: 'unrelated' },
    { query: 'cache', skillIds: ['backend.cache.unknown'] },
    { query: 'cache', limit: 0 },
  ]) {
    expect(searchKnowledgeCards('backend', [sample], query).hits).toEqual([]);
  }
  expect(searchKnowledgeCards('backend', [], { query: 'cache' }).hits).toEqual([]);
  expect(() => searchKnowledgeCards('backend', [sample], { query: 'cache', limit: -1 })).toThrow();
});

it('keeps the retrieved wording and source version for replay and validates snapshot references', () => {
  const before = card('card.backend.editions', tag, 'cache old description.');
  const snapshot = searchKnowledgeCards('backend', [before], { query: 'cache' });
  const frozen = JSON.stringify(snapshot);
  before.passages[0]!.text = 'cache new description.';
  before.version = '2';
  expect(searchKnowledgeCards('backend', [before], { query: 'cache' }).hits[0]?.cardVersion).toBe(
    '2',
  );
  expect(retrievalSnapshotSchema.parse(JSON.parse(frozen))).toEqual(snapshot);
  expect(snapshot.hits[0]).toMatchObject({
    text: 'cache old description.',
    cardVersion: '1',
    sourceUrl: 'https://example.org/notes',
  });
  const hit = snapshot.hits[0]!;
  for (const change of [
    { roleId: 'ai_app' },
    { hits: [hit, hit] },
    { limit: 0 },
    { hits: [{ ...hit, passageId: 'card.backend.other#p1' }] },
  ]) {
    expect(retrievalSnapshotSchema.safeParse({ ...snapshot, ...change }).success).toBe(false);
  }
});

it('retrieves the documented PostgreSQL example through the normal file and ranking path', async () => {
  const root = join(process.cwd(), 'content', 'examples', 'knowledge-cards');
  const query = { query: '可重复读 快照', skillIds: [tag] };
  const result = await retrievePassages('backend', query, root);
  expect(await retrievePassages('backend', query, root)).toEqual(result);
  expect(result.hits.map((hit) => hit.passageId)).toEqual([
    'card.backend.transaction-snapshots#p2',
    'card.backend.transaction-snapshots#p1',
  ]);
  expect(result.hits[0]).toMatchObject({
    cardVersion: '1',
    sourceVersion: '17',
    sourceUrl: 'https://www.postgresql.org/docs/17/transaction-iso.html',
  });
  expect((await retrievePassages('ai_app', { query: '快照' }, root)).hits).toEqual([]);
});

it('allows lesson citations from each searched library and keeps review snapshots single-role', async () => {
  const tagged = await retrievePassages('backend', {
    query: '事务提交 写入 回滚',
    skillIds: ['backend.database.transactions'],
  });
  const query =
    '判断数据库提交和工具写入超时。模型调用工单工具时缺少必填参数，格式与权限校验由谁执行？服务端事务中的分步写入能否一起回滚？';
  const pool = await findPublicLessonSources('backend', query, tagged.hits);
  expect(pool?.hits.some((h) => h.cardId === 'card.ai_app.required-tool-arguments')).toBe(true);
  expect(pool?.hits.some((h) => h.cardId === 'card.backend.atomic-commit')).toBe(true);
  expect(lessonRetrievalSnapshotSchema.safeParse(pool).success).toBe(true);
  expect(lessonRetrievalSnapshotSchema.safeParse(tagged).success).toBe(true);
  expect(retrievalSnapshotSchema.safeParse(pool).success).toBe(false);
  expect(
    lessonRetrievalSnapshotSchema.safeParse({ ...pool, sourceRoleIds: ['backend'] }).success,
  ).toBe(false);
  expect(
    lessonRetrievalSnapshotSchema.safeParse({ ...pool, hits: [pool!.hits[0], pool!.hits[0]] })
      .success,
  ).toBe(false);
});

it('pins eligible public teaching excerpts for targeted supplement without exposing scenarios or private material', async () => {
  const query = '确认曝光主体';
  const pool = await findPublicLessonSources('open', query, [], {
    roleName: '产品经理',
    criteria: ['说明指标定义'],
  });
  expect(pool?.hits.filter((h) => h.pinned).length).toBeGreaterThan(0);
  expect(
    pool?.hits
      .filter((h) => h.pinned)
      .every((h) => h.cardId.startsWith('card.public_bank.product-')),
  ).toBe(true);
  expect(pool?.hits.every((h) => !('scenario' in h))).toBe(true);
  const first = pool!.hits.find((h) => h.pinned)!;
  const lockedCardId = first.cardId.slice('card.public_bank.'.length).replace('-', '.');
  const otherEdition = await findPublicLessonSources('open', query, [], {
    roleName: '产品经理',
    criteria: ['说明指标定义'],
    lockedCardId,
  });
  expect(otherEdition?.hits.some((h) => h.cardId === first.cardId)).toBe(false);
  expect(lessonRetrievalSnapshotSchema.safeParse(pool).success).toBe(true);
  const other = await findPublicLessonSources('open', query, [], {
    roleName: '未分类方向',
    criteria: ['说明指标定义'],
  });
  expect(other?.hits.some((h) => h.pinned)).toBe(false);
});

it('can use unambiguous course vocabulary for an unclassified title without drifting to other families', async () => {
  const scope = { roleName: '未分类方向', criteria: ['说明口径'] };
  const topic = '渠道归因窗口';
  const direct = await findPublicLessonSources('open', topic + '\n怎样设置归因窗口？', [], scope);
  expect(
    direct?.hits.some((h) => h.pinned && h.cardId.startsWith('card.public_bank.operations-')),
  ).toBe(true);
  const incidental = await findPublicLessonSources('open', topic + '\n独立检验的条件', [], scope);
  expect(incidental?.hits.some((h) => h.pinned)).toBe(false);
  const ambiguous = await findPublicLessonSources(
    'open',
    topic + '和事件循环\n归因窗口与事件循环各是指什么？',
    [],
    scope,
  );
  expect(ambiguous?.hits.some((h) => h.pinned)).toBe(false);
});

it('supplements a missing criterion once and preserves the whole-query candidates', async () => {
  const query = '一个未匹配的课程标题';
  const criterion = '重复读隔离级别和快照';
  const direct = await findPublicLessonSources('open', query, []);
  const targeted = await findPublicLessonSources('open', criterion, []);
  const supplement = await findPublicLessonSources('open', query, [], {
    roleName: '未分类方向',
    criteria: [criterion, criterion],
  });
  const top = targeted!.hits[0]!.passageId;
  expect(direct!.hits.some((h) => h.passageId === top)).toBe(false);
  expect(supplement!.hits.slice(0, direct!.hits.length)).toEqual(direct!.hits);
  expect(supplement!.hits.filter((h) => h.passageId === top)).toHaveLength(1);
});
