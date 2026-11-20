const publicErrors = {
  not_found: [404, '内容不存在。'],
  forbidden: [403, '当前操作不可用。'],
  validation: [400, '请检查提交的内容。'],
  conflict: [409, '内容已发生变化，请刷新后重试。'],
  provider_error: [502, '服务暂时不可用，请稍后重试。'],
  rate_limited: [429, '尝试次数过多，请稍后再试。'],
  internal_error: [500, '服务暂时不可用，请稍后重试。'],
  unauthenticated: [401, '请先登录。'],
  account_not_found: [404, '账户不存在。'],
  project_not_found: [404, '项目不存在。'],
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
