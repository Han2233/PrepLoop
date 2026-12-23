'use client';
import { useActionState, useRef, useState } from 'react';
import { FileUp } from 'lucide-react';
import type { MaterialFormState } from '@/lib/personal-materials';
import { Button } from '../ui/button';

type Action = (state: MaterialFormState, form: FormData) => Promise<MaterialFormState>;
export function MaterialImport({
  action,
  interview = false,
}: {
  action: Action;
  interview?: boolean;
}) {
  const [state, submit, pending] = useActionState(action, {});
  const picker = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState('');
  return (
    <div className="grid gap-4">
      <form action={submit} className="grid justify-items-start gap-2">
        <input
          ref={picker}
          type="file"
          name="file"
          aria-label="面经或资料文件"
          accept=".txt,.md,.pdf,.docx"
          className="hidden"
          onChange={(event) => {
            if (event.currentTarget.files?.length) event.currentTarget.form?.requestSubmit();
          }}
        />
        <Button type="button" disabled={pending} onClick={() => picker.current?.click()}>
          <FileUp aria-hidden />
          {pending ? '正在提交…' : interview ? '上传面经' : '上传面经或资料'}
        </Button>
        <span className="text-caption text-muted-foreground">
          TXT、Markdown、文字版 PDF 或 Word（.docx），每份最多 5 MiB。
        </span>
      </form>
      <details className="text-meta">
        <summary className="text-primary w-fit cursor-pointer">直接粘贴文字</summary>
        <form action={submit} className="mt-2 grid justify-items-start gap-2">
          <textarea
            aria-label="面经或资料正文"
            name="text"
            required
            rows={5}
            maxLength={100000}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={interview ? '把包含原题的面经粘贴到这里' : '把面经或学习资料粘贴到这里'}
            className="border-input bg-background text-body w-full rounded-lg border p-3"
          />
          <Button size="sm" type="submit" disabled={pending || !value.trim()}>
            开始整理
          </Button>
        </form>
      </details>
      {state.error && (
        <p role="alert" className="text-meta text-error-foreground">
          {state.error}
        </p>
      )}
    </div>
  );
}

export function MaterialOptionsForm({
  action,
  children,
}: {
  action: Action;
  children: React.ReactNode;
}) {
  const [state, submit, pending] = useActionState(action, {});
  return (
    <form action={submit} className="mt-2 grid justify-items-start gap-3">
      {children}
      <Button type="submit" variant="secondary" size="sm" disabled={pending}>
        {pending ? '正在保存…' : '保存'}
      </Button>
      {state.error ? (
        <p role="alert" className="text-meta text-error-foreground">
          {state.error}
        </p>
      ) : (
        state.saved && (
          <span role="status" className="text-meta text-muted-foreground">
            已保存
          </span>
        )
      )}
    </form>
  );
}
