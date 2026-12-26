import { expect, it, vi } from 'vitest';
import { publicCards, type PublicCard } from '../../domain/public-bank';
import { lessonEvidence, lessonEvidenceVersion } from './lesson-evidence';
import { lessonEvidenceCatalog } from './lesson-evidence-catalog';

function basis(card: PublicCard) {
  return {
    format: 'foundation' as const,
    knowledge: card.knowledge,
    pitfall: card.pitfall,
    reference: {
      id: card.id,
      version: card.version,
      title: card.sourceTitle,
      url: card.sourceUrl,
      sourceVersion: card.sourceVersion,
    },
  };
}

const entry = basis(publicCards.find((card) => card.id === 'design.keyboard-focus')!);

it('pins a source and its scope independently of the exercise format', () => {
  const evidence = lessonEvidence(entry);
  expect(evidence).toMatchObject({
    id: entry.reference.id,
    source: { url: entry.reference.url, sourceVersion: entry.reference.sourceVersion },
  });
  expect(evidence?.rule).not.toBe(entry.knowledge);
  expect(lessonEvidence({ ...entry, format: 'experience' })).toEqual(evidence);
  expect(lessonEvidenceVersion).toMatch(/^[a-f0-9]{64}$/);
});

it('rejects a stale or contradictory source even if the topic matches', () => {
  for (const change of [
    { id: 'software.async-timeout' },
    { version: entry.reference.version + 1 },
    { sourceVersion: 'old' },
    { url: entry.reference.url + '#different' },
    { title: 'old title' },
  ]) {
    expect(
      lessonEvidence({ ...entry, reference: { ...entry.reference, ...change } }),
    ).toBeUndefined();
  }
  expect(lessonEvidence({ ...entry, knowledge: 'changed' })).toBeUndefined();
  expect(lessonEvidence({ ...entry, pitfall: 'changed' })).toBeUndefined();
  expect(lessonEvidence({ ...entry, knowledge: undefined })).toBeUndefined();
  expect(lessonEvidence({ ...entry, reference: undefined })).toBeUndefined();
  expect(lessonEvidence(undefined)).toBeUndefined();
});

it('does not copy user fields or persist changes between calls', () => {
  const foreign = { ...entry, ownerId: 'private', extra: 'unrelated text' };
  const nested = { ...entry, reference: { ...entry.reference, secret: 'private' } };
  expect(lessonEvidence(foreign)).toBeUndefined();
  expect(lessonEvidence(nested)).toBeUndefined();
  const hit = lessonEvidence(entry)!;
  hit.rule = 'private';
  hit.source.title = 'changed';
  expect(lessonEvidence(entry)?.rule).not.toBe('private');
  expect(lessonEvidence(entry)?.source.title).toEqual(entry.reference.title);
});

it('binds all curated fragments to current public editions without granting approval', () => {
  const hits = publicCards.filter((card) => lessonEvidence(basis(card)));
  expect(hits.map((card) => card.id).sort()).toEqual(
    lessonEvidenceCatalog.map((note) => note.id).sort(),
  );
  expect(new Set(hits.map((card) => card.family)).size).toBeGreaterThanOrEqual(6);
  for (const card of hits) {
    const fragment = lessonEvidence(basis(card))!;
    expect(fragment).not.toHaveProperty('approved');
    expect(fragment.source.section).toBeTruthy();
    expect(fragment.condition).toBeTruthy();
    expect(fragment.boundary).toBeTruthy();
    expect(fragment.example).toBeTruthy();
    expect(fragment.check).toBeTruthy();
  }
  expect(
    lessonEvidence(basis(publicCards.find((card) => card.id === 'software.async-timeout')!))?.source
      .section,
  ).toContain('cancel');
  expect(
    lessonEvidence(basis(publicCards.find((card) => card.id === 'frontend.request-abort')!))
      ?.related?.url,
  ).toContain('react.dev');
  expect(
    lessonEvidence(basis(publicCards.find((card) => card.id === 'data.sql-grain')!))?.related?.url,
  ).toContain('postgresql.org');
});

it('retires a fragment if the bank changes without a version bump', async () => {
  // The new task leaves every field included in the teaching basis untouched.
  // Only the fingerprint of the full public edition can detect it.
  const changed = publicCards.map((card) =>
    card.id === entry.reference.id ? { ...card, task: 'A different exercise' } : card,
  );
  vi.resetModules();
  vi.doMock('../../domain/public-bank', () => ({ publicCards: changed }));
  try {
    const updated = await import('./lesson-evidence');
    expect(updated.lessonEvidence(entry)).toBeUndefined();
    expect(updated.lessonEvidenceVersion).not.toBe(lessonEvidenceVersion);
    const other = basis(publicCards.find((card) => card.id === 'sre.tail-observability')!);
    expect(updated.lessonEvidence(other)).toEqual(lessonEvidence(other));
  } finally {
    vi.doUnmock('../../domain/public-bank');
    vi.resetModules();
  }
});

it('recomputes bounded illustrations before using them for multiple learners', () => {
  const examples = publicCards.flatMap((card) => {
    const example = lessonEvidence(basis(card))?.illustration;
    return example ? [example] : [];
  });
  expect(new Set(examples.map((x) => x.inputs.kind)).size).toBeGreaterThanOrEqual(4);
  for (const example of examples) {
    expect(example.result.kind).toBe(example.inputs.kind);
    expect(example.result.contrast).toBeDefined();
  }
});
