import { personalKeyErrors } from '../lib/deepseek-key';

const publicErrors = {
  ...personalKeyErrors,
  not_found: [404, '内容不存在。'],
  forbidden: [403, '当前操作不可用。'],
  validation: [400, '请检查提交的内容。'],
  conflict: [409, '内容已发生变化，请刷新后重试。'],
  provider_error: [502, '服务暂时不可用，请稍后重试。'],
  rate_limited: [429, '尝试次数过多，请稍后再试。'],
  internal_error: [500, '服务暂时不可用，请稍后重试。'],
  unauthenticated: [401, '请先登录。'],
  account_not_found: [404, '账户不存在。'],
  deepseek_key_format: [400, '请输入完整的 DeepSeek API Key，检查是否有空格或换行。'],
  deepseek_key_unavailable: [503, '暂时无法连接 DeepSeek，请稍后重试。'],
  project_not_found: [404, '项目不存在。'],
  prep_missing_documents: [400, '请先保存简历和岗位描述。'],
  internet_role_required: [400, '目前只支持互联网岗位，请写明目标岗位或换一份岗位说明。'],
  role_unavailable: [400, '请选择列表中的岗位方向。'],
  document_format: [415, '请选择真实的 PDF 或 DOCX 文件。'],
  document_unreadable: [400, '无法读取这个文件。请检查文件是否损坏或受密码保护，也可以粘贴文字。'],
  document_no_text: [400, '没有提取到正文。扫描件或图片请改用「粘贴文字」。'],
  document_limit: [400, '文档内容过长，请缩短资料或粘贴重点段落。'],
  media_not_found: [404, '媒体文件不存在。'],
  consent_required: [400, '请先确认有权上传这段录音。'],
  empty: [400, '录音文件不能为空。'],
  invalid_length: [400, '文件大小与请求不符。'],
  too_large: [413, '录音超过单文件大小上限。'],
  unsupported_type: [415, '不支持该录音格式，或文件内容与声明格式不符。'],
  login_failed: [401, '邮箱或密码不正确。'],
  signup_failed: [400, '暂时无法注册，请检查邮箱或尝试登录。'],
  signup_closed: [403, '当前未开放注册。'],
} as const;
export type AppErrorCode = keyof typeof publicErrors;

export class AppError<C extends AppErrorCode = AppErrorCode> extends Error {
  constructor(readonly code: C) {
    super(code);
  }
}

export function publicError(error: unknown) {
  const code: AppErrorCode =
    error instanceof AppError && Object.hasOwn(publicErrors, error.code)
      ? error.code
      : 'internal_error';
  const [status, message] = publicErrors[code];
  return { code, status, message };
}
