import { createHash } from 'node:crypto';
import { z } from 'zod';
import { lessonTeachingBasisSchema } from '../../../lib/lesson';
import { publicCards } from '../../domain/public-bank';
import { publicBankUrl, publicCardId } from '../../domain/public-card';
import { exampleProbe, runExampleProbe } from './example-probe';
import type { LessonMaterials } from './index';
import { lessonEvidenceCatalog } from './lesson-evidence-catalog';

const label = z.string().trim().min(1).max(240);
const fragment = z.strictObject({
  id: publicCardId,
  version: z.int().positive(),
  cardDigest: z.string().regex(/^[0-9a-f]{64}$/),
  section: label,
  related: z
    .strictObject({ title: label, url: publicBankUrl, sourceVersion: label, section: label })
    .optional(),
  rule: label,
  condition: label,
  boundary: label,
  example: label,
  probe: exampleProbe.optional(),
  check: label,
});

function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

// All records are local, source-backed editorial notes. A changed edition,
// including a silent edit to another field on the card, retires its note.
const notes = z
  .array(fragment)
  .refine((items) => new Set(items.map((item) => item.id)).size === items.length, {
    message: 'Each evidence source must have a single active edition.',
  })
  .parse(lessonEvidenceCatalog)
  .flatMap(({ cardDigest, section, probe, ...note }) => {
    const card = publicCards.find((item) => item.id === note.id);
    if (!card || digest(card) !== cardDigest) return [];
    const result = probe && runExampleProbe(probe);
    if (typeof result === 'string') return [];
    const source = {
      title: card.sourceTitle,
      url: card.sourceUrl,
      sourceVersion: card.sourceVersion,
      section,
    };
    return [
      {
        cardDigest,
        card,
        evidence: {
          ...note,
          cardVersion: card.version,
          source,
          ...(probe && result && { illustration: { inputs: probe, result } }),
        },
      },
    ];
  });

// Version the verified input as well as the notes themselves. Do not rely on a
// caller remembering to invalidate a cached course after a source disappears.
export const lessonEvidenceVersion = digest([
  'source-notes-v1',
  notes.map(({ cardDigest, evidence }) => [cardDigest, evidence]),
]);

/** A cross-check for authors and reviewers, never a publication decision. */
export function lessonEvidence(basis: LessonMaterials['teachingBasis']) {
  if (!basis?.reference || !lessonTeachingBasisSchema.safeParse(basis).success) return;
  const ref = basis.reference;
  const item = notes.find(({ card }) => card.id === ref.id);
  if (!item) return;
  const { card, evidence } = item;
  if (
    card.version !== ref.version ||
    card.sourceTitle !== ref.title ||
    card.sourceUrl !== ref.url ||
    card.sourceVersion !== ref.sourceVersion ||
    card.knowledge !== basis.knowledge ||
    card.pitfall !== basis.pitfall
  )
    return;
  // Never return caller-owned fields or share mutable data between lessons.
  return structuredClone(evidence);
}
