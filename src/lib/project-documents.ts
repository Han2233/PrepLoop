import { z } from 'zod';
import { roleIdSchema } from './role-id';

export const documentKinds = ['resume', 'job_description'] as const;
export const documentKindSchema = z.enum(documentKinds);
export type DocumentKind = z.infer<typeof documentKindSchema>;
export const documentLabels = { resume: '简历', job_description: '岗位描述' } as const;
export const documentMime = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
} as const;
export const maxDocumentBytes = 5 * 1024 * 1024;
export const maxDocumentChars = 100_000;
export const projectIdSchema = z.uuid().toLowerCase();
export const projectInputSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, '请填写项目名称。')
    .max(100, '项目名称最多 100 个字符。')
    .refine((value) => !value.includes('\0'), '项目名称中含有无效字符。'),
  roleId: roleIdSchema,
});
export const documentTextSchema = z
  .string()
  .trim()
  .min(1, '请填写资料正文。')
  .max(maxDocumentChars, '资料正文最多 10 万个字符。')
  .refine((value) => !value.includes('\0'), '正文含有无效字符，请重新粘贴纯文本。');
export const documentInputSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('text'), text: documentTextSchema }),
  z.object({
    mode: z.literal('file'),
    file: z
      .file('请选择文件。')
      .min(1, '请选择有内容的文件。')
      .max(maxDocumentBytes, '文件最多 5 MiB。'),
  }),
]);
export type DocumentInput = z.infer<typeof documentInputSchema>;
export type ProjectFormState = {
  errors?: Partial<Record<'title' | 'roleId' | 'text' | 'file' | 'form', string>>;
};
export type ProjectFormAction = (
  state: ProjectFormState,
  form: FormData,
) => Promise<ProjectFormState>;
