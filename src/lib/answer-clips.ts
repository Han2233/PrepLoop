import { z } from 'zod';

export const clipTarget = z.object({
  projectId: z.uuid(),
  interviewId: z.uuid(),
  seq: z.coerce.number().int().positive(),
  clipId: z.uuid(),
});
export type ClipTarget = z.infer<typeof clipTarget>;
export const clipResult = z.discriminatedUnion('status', [
  z.object({ status: z.literal('pending'), assetId: z.uuid() }),
  z.object({ status: z.literal('ready'), assetId: z.uuid(), text: z.string() }),
  z.object({ status: z.literal('failed'), assetId: z.uuid() }),
]);
export type ClipResult = z.infer<typeof clipResult>;
export function clipPath(t: ClipTarget) {
  return (
    '/api/projects/' +
    t.projectId +
    '/interviews/' +
    t.interviewId +
    '/turns/' +
    t.seq +
    '/clips/' +
    t.clipId
  );
}
