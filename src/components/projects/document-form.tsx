'use client';

import { FileUp, TextAlignStart } from 'lucide-react';
import Link from 'next/link';
import { useActionState, useState } from 'react';
import {
  documentMime,
  maxDocumentBytes,
  maxDocumentChars,
  type ProjectFormAction,
} from '@/lib/project-documents';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

export function DocumentForm({
  action,
  initialText,
  cancelPath,
  label,
}: {
  action: ProjectFormAction;
  initialText: string;
  cancelPath: string;
  label: string;
}) {
  const [state, submit, pending] = useActionState(action, {});
  const [mode, setMode] = useState<'text' | 'file'>('text');
  const [text, setText] = useState(initialText);
  const [fileError, setFileError] = useState('');
  const choices = [
    { id: 'text', label: '粘贴文字', icon: TextAlignStart },
    { id: 'file', label: '上传文件', icon: FileUp },
  ] as const;
  const error = mode === 'file' ? fileError || state.errors?.file : state.errors?.text;
  // Successful saves navigate away. Keep the selected source and draft on validation errors.
  return (
    <form action={submit} onReset={(event) => event.preventDefault()} className="grid gap-4">
      <fieldset>
        <legend className="sr-only">输入方式</legend>
        <div className="bg-muted inline-flex flex-wrap gap-1 rounded-full p-1">
          {choices.map(({ id, label: name, icon: Icon }) => (
            <label
              key={id}
              className={cn(
                'text-meta text-muted-foreground has-focus-visible:ring-ring inline-flex min-h-8 cursor-pointer items-center gap-2 rounded-full px-3 font-medium has-focus-visible:ring-2',
                mode === id && 'bg-card text-foreground',
              )}
            >
              <input
                type="radio"
                name="mode"
                value={id}
                checked={mode === id}
                onChange={() => {
                  setMode(id);
                  setFileError('');
                }}
                className="sr-only"
              />
              <Icon aria-hidden className="size-4" />
              {name}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-2">
        {mode === 'text' ? (
          <>
            <label className="text-body font-medium" htmlFor="document-text">
              {label}正文
            </label>
            <textarea
              id="document-text"
              name="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={maxDocumentChars}
              required
              rows={12}
              aria-invalid={!!error}
              aria-describedby={error ? 'document-error' : undefined}
              className="border-input bg-background text-body aria-invalid:border-error-foreground w-full resize-y rounded-lg border p-3 leading-relaxed"
            />
          </>
        ) : (
          <>
            <label className="text-body font-medium" htmlFor="document-file">
              选择{label}文件
            </label>
            <Input
              id="document-file"
              name="file"
              type="file"
              required
              accept={['.pdf', '.docx', ...Object.values(documentMime)].join(',')}
              className="file:text-meta h-auto py-2 file:me-3 file:font-medium"
              aria-invalid={!!error}
              aria-describedby={'file-hint' + (error ? ' document-error' : '')}
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                setFileError(
                  file && file.size > maxDocumentBytes ? '文件最多 5 MiB，请重新选择。' : '',
                );
              }}
            />
            <p id="file-hint" className="text-meta text-muted-foreground">
              支持 PDF 和 DOCX，最多 5 MiB。扫描件可切换到「粘贴文字」。
            </p>
          </>
        )}
        {error && (
          <p id="document-error" role="alert" className="text-meta text-error-foreground">
            {error}
          </p>
        )}
      </div>
      {state.errors?.form && (
        <p role="alert" className="text-meta text-error-foreground">
          {state.errors.form}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pending || !!fileError} aria-busy={pending}>
          {pending ? '保存中…' : '保存版本'}
        </Button>
        <Button asChild variant="ghost">
          <Link href={cancelPath}>取消</Link>
        </Button>
      </div>
    </form>
  );
}
