import { z } from 'zod';
import type { InterviewSettings } from './interviews';

export const interviewPressureSchema = z.enum(['supportive', 'standard', 'grilling']);
export type InterviewPressure = z.infer<typeof interviewPressureSchema>;
export const defaultInterviewPressure: InterviewPressure = 'standard';

export const pressureLabels = {
  supportive: '温和引导',
  standard: '标准大厂',
  grilling: '压力深挖',
} satisfies Record<InterviewPressure, string>;

export const sessionOptionsSchema = z.strictObject({
  round: z.enum(['combined', 'hr', 'manager', 'professional', 'project_deep_dive']),
  minutes: z
    .union([z.literal(5), z.literal(15), z.literal(30), z.literal(45), z.literal(60)])
    .optional(),
  pressure: interviewPressureSchema.optional(),
  areaId: z.string().trim().min(1).optional(),
  intent: z.enum(['expand', 'review']).optional(),
});
export type SessionOptions = z.infer<typeof sessionOptionsSchema>;

export const roundLabels = {
  combined: '综合面',
  project_deep_dive: '简历项目深挖',
  professional: '专业面',
  manager: '业务主管面',
  hr: 'HR 初面',
} satisfies Record<SessionOptions['round'], string>;

export const sessionMinutes = { 5: 1, 15: 3, 30: 6, 45: 9, 60: 12 } as const;

export function resolveInterviewPressure(
  session?: Pick<SessionOptions, 'pressure'> | null,
): InterviewPressure {
  return session?.pressure ?? defaultInterviewPressure;
}

export function sessionCount(options: SessionOptions, settings: InterviewSettings): number {
  return options.minutes === undefined
    ? settings.mainQuestionCount
    : sessionMinutes[options.minutes];
}

export function sessionReserveCount({ round, minutes }: SessionOptions): number {
  if (minutes === undefined || minutes < 30 || (round !== 'professional' && round !== 'combined'))
    return 0;
  return Math.floor(minutes / 15);
}

export function sessionLabel({ round, minutes, pressure }: SessionOptions): string {
  return [
    roundLabels[round],
    minutes && minutes + ' 分钟',
    pressure && pressure !== defaultInterviewPressure && pressureLabels[pressure],
  ]
    .filter(Boolean)
    .join(' · ');
}
