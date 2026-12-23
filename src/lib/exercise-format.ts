import { z } from 'zod';

export const exerciseFormat = z.enum(['foundation', 'experience', 'scenario', 'task']);
export type ExerciseFormat = z.infer<typeof exerciseFormat>;
export const formatNames: Record<ExerciseFormat, string> = {
  foundation: '专业基础',
  experience: '项目经历',
  scenario: '案例推演',
  task: '现场练习',
};
