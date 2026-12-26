import { z } from 'zod';
import { lessonEvidence } from './lesson-evidence';
import { generateStructured } from '../../ai';
import type { CallContext } from '../../ai/call-record';
import type { LessonMaterials } from './index';
import { lessonOpeningAuditPrompt } from './prompts';
import type { AuthoredLessonDraft } from './schema';

const check = z.strictObject({
  ok: z.boolean(),
  quote: z.string().trim().min(2).max(200),
  reason: z.string().trim().min(1).max(240),
});

export const openingAuditSchema = z.strictObject({
  accuracy: check,
  scope: check,
  delivery: check,
});

export function openingReady(audit: z.infer<typeof openingAuditSchema>) {
  return Object.values(audit).every((row) => row.ok);
}

export function auditOpening(
  materials: LessonMaterials,
  opening: AuthoredLessonDraft['steps'][number],
  ctx: CallContext,
  signal?: AbortSignal,
  generate = generateStructured,
) {
  const lines = Object.fromEntries(
    [opening.body, opening.narration, ...diagramWords(opening.diagram)]
      .flatMap((text) =>
        text
          .split(/(?<=[。！？!?])|\n+/u)
          .map((line) => line.trim())
          .filter(Boolean),
      )
      .map((line, index) => ['line-' + (index + 1), line]),
  );
  const sample = {
    ok: true,
    quote: 'line-1',
    reason: '指出题设中的具体条件或事实并核对。',
  };
  return generate({
    purpose: 'lesson.audit_opening',
    prompt: lessonOpeningAuditPrompt,
    schema: openingAuditSchema.superRefine((audit, zctx) => {
      for (const [kind, row] of Object.entries(audit)) {
        if (!Object.hasOwn(lines, row.quote))
          zctx.addIssue({
            code: 'custom',
            path: [kind, 'quote'],
            message: 'Choose a line id from the draft.',
          });
      }
    }),
    example: { accuracy: sample, scope: sample, delivery: sample },
    messages: [
      {
        role: 'user',
        content: JSON.stringify({
          materials,
          sourceNote: lessonEvidence(materials.teachingBasis),
          opening,
          lines,
        }),
      },
    ],
    ctx,
    signal,
  });
}

function diagramWords(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (value && typeof value === 'object') return Object.values(value).flatMap(diagramWords);
  return [];
}
