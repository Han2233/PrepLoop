import { z } from 'zod';

export const roleLabels = {
  unknown: '待确认',
  candidate: '候选人',
  interviewer: '面试官',
} as const;
export const partLabels = {
  outside: '不参与复盘',
  main: '新主问题',
  follow_up: '新追问',
  question: '延续提问',
  answer: '回答本题',
} as const;
export const correctionRole = z.enum(['unknown', 'candidate', 'interviewer']);
export const correctionRows = z
  .array(
    z.strictObject({
      from: z.int().positive(),
      to: z.int().positive(),
      role: correctionRole,
      part: z.enum(['outside', 'main', 'follow_up', 'question', 'answer']),
      text: z.string().trim().min(1),
    }),
  )
  .min(1);
export type EditRow = z.infer<typeof correctionRows>[number];
export type SpeechRow = EditRow & {
  speakerLabel: string | null;
  startMs: number | null;
  endMs: number | null;
  timingPrecision: string;
};

export function assignCandidate<T extends EditRow & { speakerLabel: string | null }>(
  rows: T[],
  label: string,
) {
  const twoSpeakers =
    new Set(rows.flatMap((r) => (r.speakerLabel === null ? [] : [r.speakerLabel]))).size === 2;
  let previous: EditRow['role'] = 'unknown';
  let hasQuestion = false;
  return rows.map((row) => {
    const role =
      row.speakerLabel === label
        ? 'candidate'
        : row.speakerLabel !== null && twoSpeakers
          ? 'interviewer'
          : 'unknown';
    let part: EditRow['part'] = 'outside';
    if (role === 'interviewer') {
      part = previous === role ? 'question' : 'main';
      hasQuestion = true;
    } else if (role === 'candidate' && hasQuestion) part = 'answer';
    previous = role;
    return { ...row, role, part };
  });
}

export function timeLabel(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}
