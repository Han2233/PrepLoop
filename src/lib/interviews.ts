import { z } from 'zod';
import { scratchpadModeSchema, type ScratchpadMode } from './role-archetype';

export const interviewIds = z.strictObject({ projectId: z.uuid(), interviewId: z.uuid() });
export const answerLimit = 8000;
export const interviewAnswer = z
  .string()
  .max(answerLimit)
  .refine((s) => s.trim().length > 0 && !s.includes('\0'));
export const interviewSeq = z.int().positive();

export const scratchpadModeLabels = {
  code_sql: '代码 / SQL',
  prd_metrics: '指标树 / PRD',
  arch_flow: '流程 / 架构',
} satisfies Record<ScratchpadMode, string>;

export const interviewScratchpadSchema = z.object({
  mode: scratchpadModeSchema,
  content: z
    .string()
    .trim()
    .max(8000)
    .refine((value) => !value.includes('\0')),
});
export type InterviewScratchpad = z.infer<typeof interviewScratchpadSchema>;

export interface ParsedScratchpad {
  mode: ScratchpadMode;
  label: string;
  content: string;
  lines: string[];
}

const scratchpadLabelToMode = new Map<string, ScratchpadMode>(
  (Object.entries(scratchpadModeLabels) as [ScratchpadMode, string][]).map(([mode, label]) => [
    label,
    mode,
  ]),
);

export function formatAnswerWithScratchpad(
  answerText: string,
  scratchpad?: InterviewScratchpad | null,
): string {
  const rawContent = scratchpad?.content.trim() ?? '';
  if (!scratchpad || !rawContent) return answerText;
  const label = scratchpadModeLabels[scratchpad.mode];
  const numbered = rawContent
    .replace(/\r\n?/gu, '\n')
    .split('\n')
    .map((line, index) => `${index + 1}: ${line}`)
    .join('\n');
  const block = `[工作台草稿 · ${label}]\n${numbered}`;
  const trimmedAnswer = answerText.trimEnd();
  return trimmedAnswer.trim().length > 0 ? `${trimmedAnswer}\n\n${block}` : block;
}

export function parseScratchpadFromAnswer(text: string): {
  answerText: string;
  scratchpad: ParsedScratchpad | null;
} {
  const match = /(?:^|\n\n)\[工作台草稿 · ([^\]]+)\]\n([\s\S]+)$/u.exec(text);
  if (!match) return { answerText: text, scratchpad: null };
  const label = match[1]!;
  const mode = scratchpadLabelToMode.get(label);
  if (!mode) return { answerText: text, scratchpad: null };
  const rawLines = match[2]!.replace(/\r\n?/gu, '\n').split('\n');
  const lines = rawLines.map((line) => line.replace(/^\d+:\s?/u, ''));
  return {
    answerText: text.slice(0, match.index),
    scratchpad: {
      mode,
      label,
      content: lines.join('\n'),
      lines,
    },
  };
}
export function interviewPath(projectId: string, interviewId: string) {
  return '/projects/' + projectId + '/interviews/' + interviewId;
}
export function questionLabel(mainIndex: number, followUpIndex: number) {
  return '第 ' + (mainIndex + 1) + ' 题' + (followUpIndex ? ' · 追问 ' + followUpIndex : '');
}

export const mainQuestionRange = { min: 1, max: 10 } as const;
export const followUpRange = { min: 0, max: 5 } as const;
export const maxFollowUpsSchema = z.int().min(followUpRange.min).max(followUpRange.max);
export const interviewSettingsSchema = z.strictObject({
  mainQuestionCount: z.int().min(mainQuestionRange.min).max(mainQuestionRange.max),
  maxFollowUps: maxFollowUpsSchema,
});
export type InterviewSettings = z.infer<typeof interviewSettingsSchema>;
export const defaultInterviewSettings: InterviewSettings = {
  mainQuestionCount: 3,
  maxFollowUps: 2,
};

const integerField = z.string().regex(/^\d+$/).transform(Number);
export const interviewSettingsFormSchema = z
  .strictObject({
    mainQuestionCount: integerField,
    maxFollowUps: integerField,
  })
  .pipe(interviewSettingsSchema);
export type SettingsResult = { saved?: InterviewSettings; error?: string };

export function limitInterviewSettings(settings: InterviewSettings, availableTopics: number) {
  return {
    ...settings,
    mainQuestionCount: Math.min(settings.mainQuestionCount, availableTopics),
  };
}

/** Planning estimate only: 3 minutes per main answer, plus up to 1 minute per follow-up. */
export function interviewPreview(
  { mainQuestionCount: count, maxFollowUps: limit }: InterviewSettings,
  mode: 'settings' | 'start' = 'settings',
) {
  const minutes = count * 3;
  const duration = limit ? minutes + '–' + (minutes + count * limit) : String(minutes);
  const follow = !limit
    ? '不追问'
    : mode === 'start'
      ? '最多回答 ' + count * (limit + 1) + ' 次'
      : '每题最多追问 ' + limit + ' 次';
  return count + ' 道主问题 · ' + follow + ' · 约 ' + duration + ' 分钟';
}
