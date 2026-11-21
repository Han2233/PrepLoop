import type { RoleId } from '../../lib/role-id';
import type { KnowledgeCard } from '../content/knowledge-card';
import { loadKnowledgeCards } from '../content/load-knowledge-cards';
import { loadRoleConfig } from '../content/load-role-config';
import {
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

/** Compute corpus statistics after applying the role and skill filters. */
export function searchKnowledgeCards(
  roleId: RoleId,
  cards: readonly KnowledgeCard[],
  input: RetrievalQuery,
): RetrievalSnapshot {
  const { query, skillIds, limit } = retrievalQuerySchema.parse(input);
  const filters = [...new Set(skillIds)].sort();
  const terms = [...new Set(tokenize(query))].sort();
  const snapshot: RetrievalSnapshot = {
    method: retrievalDefaults.method,
    roleId,
    query,
    skillIds: filters,
    limit,
    hits: [],
  };
  if (!terms.length || !limit) return retrievalSnapshotSchema.parse(snapshot);

  const documents = cards
    .filter(
      (card) =>
        card.id.startsWith('card.' + roleId + '.') &&
        (!filters.length || card.skills.some((skill) => filters.includes(skill))),
    )
    .flatMap((card) =>
      card.passages.map((passage) => {
        const tokens = tokenize(passage.text);
        const counts = new Map<string, number>();
        for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
        return { card, passage, counts, length: tokens.length };
      }),
    );

  const totalLength = documents.reduce((sum, doc) => sum + doc.length, 0);
  if (!totalLength) return retrievalSnapshotSchema.parse(snapshot);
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
  snapshot.hits = hits.slice(0, limit);
  return retrievalSnapshotSchema.parse(snapshot);
}

export async function retrievePassages(
  roleId: RoleId,
  query: RetrievalQuery,
  cardsRoot?: string,
): Promise<RetrievalSnapshot> {
  const role = await loadRoleConfig(roleId);
  return searchKnowledgeCards(role.roleId, await loadKnowledgeCards(role, cardsRoot), query);
}
