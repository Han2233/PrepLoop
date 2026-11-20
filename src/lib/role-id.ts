import { z } from 'zod';

export const roleIdSchema = z
  .string()
  .regex(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/, '岗位 ID 须使用小写字母、数字或下划线');
export type RoleId = z.infer<typeof roleIdSchema>;
