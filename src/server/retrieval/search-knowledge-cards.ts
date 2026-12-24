import type { RoleId } from '../../lib/role-id';
import { publicFamily } from '../domain/interview-library';
import { publicCards } from '../domain/public-bank';
import type { KnowledgeCard } from '../content/knowledge-card';
import { listCardRoleIds, loadKnowledgeCards } from '../content/load-knowledge-cards';
import { loadRoleConfig } from '../content/load-role-config';
import {
  publicLessonSourcesSchema,
  retrievalDefaults,
  retrievalQuerySchema,
  retrievalSnapshotSchema,
  type RetrievalHit,
  type RetrievalQuery,
  type RetrievalSnapshot,
} from './retrieval-snapshot';

const { k1, b } = retrievalDefaults;

export function tokenize(text: string): string[] {
  const runs =
    text
      .normalize('NFKC')
      .toLowerCase()
      .match(/\p{Script=Han}+|[\p{Script=Latin}\p{N}]+/gu) ?? [];
  const tokens: string[] = [];
  for (const run of runs) {
    if (!/^\p{Script=Han}/u.test(run)) {
      tokens.push(run);
      continue;
    }
    const characters = [...run];
    if (characters.length === 1) tokens.push(run);
    for (let i = 1; i < characters.length; i++) {
      tokens.push(characters[i - 1]! + characters[i]!);
    }
  }
  return tokens;
}

function rankPassages(
  cards: readonly KnowledgeCard[],
  query: string,
  limit = Infinity,
): RetrievalHit[] {
  const terms = [...new Set(tokenize(query))].sort();
  if (!terms.length || !limit) return [];
  const documents = cards.flatMap((card) =>
    card.passages.map((passage) => {
      const tokens = tokenize(passage.text);
      const counts = new Map<string, number>();
      for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
      return { card, passage, counts, length: tokens.length };
    }),
  );
  const totalLength = documents.reduce((sum, doc) => sum + doc.length, 0);
  if (!totalLength) return [];
  const averageLength = totalLength / documents.length;
  const weights = terms.map((term) => {
    const df = documents.filter((doc) => doc.counts.has(term)).length;
    return { term, idf: Math.log1p((documents.length - df + 0.5) / (df + 0.5)) };
  });

  const hits: RetrievalHit[] = [];
  for (const { card, passage, counts, length } of documents) {
    let score = 0;
    const norm = k1 * (1 - b + (b * length) / averageLength);
    for (const { term, idf } of weights) {
      const frequency = counts.get(term) ?? 0;
      score += (idf * frequency * (k1 + 1)) / (frequency + norm);
    }
    if (score > 0)
      hits.push({
        ...passage,
        score,
        cardId: card.id,
        cardVersion: card.version,
        title: card.title,
        sourceTitle: card.sourceTitle,
        sourceUrl: card.sourceUrl,
        sourceVersion: card.sourceVersion,
        retrievedAt: card.retrievedAt,
      });
  }
  hits.sort(
    (left, right) =>
      right.score - left.score ||
      (left.passageId < right.passageId ? -1 : left.passageId > right.passageId ? 1 : 0),
  );
  return hits.slice(0, limit);
}

export function searchKnowledgeCards(
  roleId: RoleId,
  cards: readonly KnowledgeCard[],
  input: RetrievalQuery,
): RetrievalSnapshot {
  const { query, skillIds, limit } = retrievalQuerySchema.parse(input);
  const filters = [...new Set(skillIds)].sort();
  const eligible = cards.filter(
    (card) =>
      card.id.startsWith('card.' + roleId + '.') &&
      (!filters.length || card.skills.some((skill) => filters.includes(skill))),
  );
  return retrievalSnapshotSchema.parse({
    method: retrievalDefaults.method,
    roleId,
    query,
    skillIds: filters,
    limit,
    hits: rankPassages(eligible, query, limit),
  });
}

// An open job title may say little about the discipline of a specific lesson.
// Admit a reserve only if the topic and exercise name the same concept, and
// all such matches point to one family. A résumé, other tasks and feedback
// must never resolve an ambiguous topic.
function lessonFamily(roleName: string, query: string) {
  const explicit = publicFamily(roleName, '');
  if (explicit) return explicit;
  const [title, exercise] = query.normalize('NFKC').toLowerCase().split('\n');
  if (!title || !exercise) return;
  const names = new Set(tokenize(title));
  const task = new Set(tokenize(exercise));
  const matches = publicCards.filter((card) =>
    card.terms.some((value) => {
      const term = value.normalize('NFKC').toLowerCase();
      if (term.length < 2) return false;
      if (/\p{Script=Han}/u.test(term)) return title.includes(term) && exercise.includes(term);
      const tokens = tokenize(term);
      return tokens.length > 0 && tokens.every((t) => names.has(t) && task.has(t));
    }),
  );
  return new Set(matches.map((card) => card.family)).size === 1 ? matches[0]!.family : undefined;
}

// Score every eligible public passage with statistics from the same corpus.
export async function findPublicLessonSources(
  projectRoleId: RoleId,
  query: string,
  tagged: readonly RetrievalHit[],
  lesson?: { roleName: string; criteria: readonly string[]; lockedCardId?: string },
) {
  const sourceRoleIds = await listCardRoleIds();
  const libraries = await Promise.all(
    sourceRoleIds.map(async (id) => loadKnowledgeCards(await loadRoleConfig(id))),
  );
  const corpus = libraries.flat();
  const ranked = rankPassages(corpus, query);
  const limit = 10;
  let hits = ranked.slice(0, limit);
  if (tagged.length) {
    const foreign = (hit: RetrievalHit) => !hit.cardId.startsWith('card.' + projectRoleId + '.');
    if (!ranked.slice(0, retrievalDefaults.limit).some(foreign)) return;
    // Keep the tagged evidence available when a second library also matches the exercise.
    const peers = ranked.filter(foreign).slice(0, limit - tagged.length);
    const eligible = new Set([...tagged, ...peers].map((h) => h.passageId));
    hits = ranked.filter((h) => eligible.has(h.passageId));
  }
  // A long exercise can drown out a short secondary criterion. Preserve the
  // original candidates and admit at most one additional top hit per criterion.
  const included = new Set(hits.map((h) => h.passageId));
  for (const criterion of lesson?.criteria ?? []) {
    if (hits.length === limit + retrievalDefaults.limit) break;
    const [best] = rankPassages(corpus, criterion, 1);
    if (best && !included.has(best.passageId)) {
      hits.push(best);
      included.add(best.passageId);
    }
  }
  // Freeze the role's curated explanations before the worker starts. The
  // selector only receives matching excerpts after independent planning.
  // Never use a newer edition of the lesson's already locked card.
  const family = lesson && lessonFamily(lesson.roleName, query);
  if (family) {
    const reserve = publicCards.filter(
      (card) => card.family === family && card.id !== lesson.lockedCardId,
    );
    // Bound job payloads as the bank grows. Candidate order stays deterministic.
    const reserveLimit = 24;
    if (reserve.length > reserveLimit) {
      const words = new Set(tokenize(query));
      const scores = new Map(
        reserve.map((card) => [
          card,
          new Set(
            tokenize([card.title, ...card.terms, card.knowledge, card.pitfall].join(' ')).filter(
              (t) => words.has(t),
            ),
          ).size,
        ]),
      );
      reserve.sort((a, b) => scores.get(b)! - scores.get(a)!);
      reserve.length = reserveLimit;
    }
    if (reserve.length && !sourceRoleIds.includes('public_bank')) sourceRoleIds.push('public_bank');
    for (const card of reserve) {
      const cardId = 'card.public_bank.' + card.id.replace('.', '-');
      hits.push({
        cardId,
        cardVersion: String(card.version),
        passageId: cardId + '#p1',
        title: card.title,
        sourceTitle: card.sourceTitle,
        sourceUrl: card.sourceUrl,
        sourceVersion: card.sourceVersion,
        text: card.knowledge + '\n' + card.pitfall,
        pinned: true,
        score: 1,
      });
    }
  }
  return publicLessonSourcesSchema.parse({
    method: 'lesson-bm25-v2',
    roleId: projectRoleId,
    sourceRoleIds,
    query,
    skillIds: [],
    limit: Math.max(limit, hits.length),
    hits,
  });
}

export async function retrievePassages(
  roleId: RoleId,
  query: RetrievalQuery,
  cardsRoot?: string,
): Promise<RetrievalSnapshot> {
  const role = await loadRoleConfig(roleId);
  return searchKnowledgeCards(role.roleId, await loadKnowledgeCards(role, cardsRoot), query);
}
