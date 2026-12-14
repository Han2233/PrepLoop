'use client';

import { useActionState, useId } from 'react';
import { KeyRound } from 'lucide-react';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Input } from '../ui/input';

type Result = { error?: string; message?: string };

export function DeepSeekKeyForm({
  suffix,
  action,
  continuePreparation = false,
  onSaved,
}: {
  suffix: string | null;
  action: (previous: Result, form: FormData) => Promise<Result>;
  continuePreparation?: boolean;
  onSaved?: () => void;
}) {
  const fieldId = useId();
  const [result, submit, pending] = useActionState(async (previous: Result, form: FormData) => {
    const result = await action(previous, form);
    if (result.message && form.get('intent') === 'save') onSaved?.();
    return result;
  }, {});
  return (
    <Card id="deepseek-key" className="grid max-w-2xl scroll-mt-4 gap-3">
      <h2 className="text-title flex items-center gap-2 font-semibold">
        <KeyRound aria-hidden className="text-primary-soft-foreground size-5" /> DeepSeek API Key
      </h2>
      <p className="text-meta text-muted-foreground">
        学习、面试和复盘使用你自己的 Key，费用计入你的 DeepSeek 账户。{' '}
        <a
          className="text-primary underline underline-offset-2"
          href="https://platform.deepseek.com/api_keys"
          target="_blank"
          rel="noreferrer"
        >
          获取 Key
        </a>
      </p>
      {suffix && (
        <p className="text-meta">
          已配置的 Key 尾号为 <bdi className="font-mono">{suffix}</bdi>
        </p>
      )}
      <form action={submit} className="grid gap-2">
        <label htmlFor={fieldId} className="text-meta font-medium">
          {suffix ? '更换 Key' : '添加个人 Key'}
        </label>
        <Input
          id={fieldId}
          name="apiKey"
          type="password"
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="none"
          maxLength={512}
          required
          disabled={pending}
          placeholder="粘贴 DeepSeek API Key"
          aria-describedby={fieldId + '-help'}
        />
        <p id={fieldId + '-help'} className="text-caption text-muted-foreground">
          保存前会向 DeepSeek 发送一条简短的验证请求。
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" name="intent" value="save" disabled={pending}>
            {pending ? '处理中…' : continuePreparation ? '验证 Key 并生成路线' : '验证并保存'}
          </Button>
          {suffix && (
            <Button
              type="submit"
              name="intent"
              value="remove"
              formNoValidate
              variant="secondary"
              disabled={pending}
            >
              移除 Key
            </Button>
          )}
        </div>
        {result.error && (
          <p role="alert" className="text-meta text-error-foreground">
            {result.error}
          </p>
        )}
        {result.message && (
          <p role="status" className="text-meta text-muted-foreground">
            {result.message}
          </p>
        )}
      </form>
    </Card>
  );
}
