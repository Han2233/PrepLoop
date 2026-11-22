export const personalKeyErrors = {
  deepseek_key_required: [409, '请先到「我的账户」添加自己的 DeepSeek API Key。'],
  deepseek_key_unreadable: [409, '请到「我的账户」重新保存你的 DeepSeek API Key。'],
  deepseek_key_rejected: [400, 'DeepSeek 拒绝了这个 Key，请到「我的账户」核对并更换。'],
  deepseek_balance: [402, '这个 Key 对应的 DeepSeek 账户余额不足。'],
} as const;

export function isPersonalKeyErrorCode(code: unknown): code is keyof typeof personalKeyErrors {
  return typeof code === 'string' && Object.hasOwn(personalKeyErrors, code);
}

export function personalKeyErrorMessage(code: unknown) {
  return isPersonalKeyErrorCode(code) ? personalKeyErrors[code][1] : undefined;
}
