import { z } from 'zod';
import { lessonSchema, stepSchema } from '../../../lib/lesson';

const draftSchema = lessonSchema.omit({ skillId: true, sourcePassageIds: true }).extend({
  steps: z
    .array(
      stepSchema.extend({
        sourceNumbers: z.array(z.int().positive()).max(5),
      }),
    )
    .min(2)
    .max(6),
});
export type LessonDraft = z.infer<typeof draftSchema>;
export function tutorSchema(sourceCount: number, renderDiagram: (code: string) => string | null) {
  return draftSchema.superRefine((draft, ctx) => {
    if (!draft.steps.some((s) => s.diagram) || !draft.steps.some((s) => s.check)) {
      ctx.addIssue({ code: 'custom', message: 'Include a diagram and an embedded question.' });
    }
    const citations = draft.steps.flatMap((s) => s.sourceNumbers);
    if ((sourceCount > 0 && !citations.length) || citations.some((n) => n > sourceCount)) {
      ctx.addIssue({ code: 'custom', message: 'Cite supplied passages by number.' });
    }
    for (const [i, step] of draft.steps.entries()) {
      if (step.diagram && !renderDiagram(step.diagram.code))
        ctx.addIssue({
          code: 'custom',
          path: ['steps', i, 'diagram'],
          message: 'Invalid lesson diagram.',
        });
    }
  });
}
