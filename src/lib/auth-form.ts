import { z } from 'zod';

export const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('请输入有效的邮箱地址。')),
  password: z.string().min(8, '密码至少需要 8 个字符。').max(128, '密码最多可用 128 个字符。'),
});

export const preparationHandoffSchema = z.string().regex(/^[a-f0-9]{32}$/);

export function withPreparationHandoff(path: string, handoff: string | undefined) {
  return handoff ? path + '?prepare=' + encodeURIComponent(handoff) : path;
}

export type Credentials = z.infer<typeof credentialsSchema>;

export type AuthFormState = {
  email?: string;
  errors?: { email?: string[]; password?: string[] };
  message?: string;
};
