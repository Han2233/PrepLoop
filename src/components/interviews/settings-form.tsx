'use client';

import { useActionState, useState } from 'react';
import {
  interviewPreview,
  mainQuestionRange,
  followUpRange,
  type InterviewSettings,
  type SettingsResult,
} from '@/lib/interviews';
import { Button } from '../ui/button';

const fields = [
  { name: 'mainQuestionCount', label: '主问题数', unit: '道', range: mainQuestionRange },
  { name: 'maxFollowUps', label: '每道主问题最多追问', unit: '次', range: followUpRange },
] as const;

export function InterviewSettingsForm({
  initial,
  action,
}: {
  initial: InterviewSettings;
  action: (previous: SettingsResult, form: FormData) => Promise<SettingsResult>;
}) {
  const [values, setValues] = useState(initial);
  const [result, submit, pending] = useActionState(action, {});
  const saved =
    result.saved?.mainQuestionCount === values.mainQuestionCount &&
    result.saved?.maxFollowUps === values.maxFollowUps;
  return (
    <form action={submit} className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map(({ name, label, unit, range }) => (
          <label key={name} className="grid gap-2">
            <span className="text-body font-medium">{label}</span>
            <select
              name={name}
              value={values[name]}
              disabled={pending}
              onChange={(event) => setValues({ ...values, [name]: Number(event.target.value) })}
              className="border-input bg-background text-body h-10 w-full rounded-lg border px-3"
            >
              {Array.from(
                { length: range.max - range.min + 1 },
                (_, index) => index + range.min,
              ).map((value) => (
                <option key={value} value={value}>
                  {value === 0 ? '0 次（关闭追问）' : value + ' ' + unit}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <p aria-live="polite" className="text-meta text-muted-foreground">
        {interviewPreview(values)}。按主问题 3 分钟、追问 1 分钟估算，不限时。
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" disabled={pending} aria-busy={pending}>
          {pending ? '保存中…' : '保存设置'}
        </Button>
        <span role="status" className="text-meta text-muted-foreground">
          {!pending && saved ? '设置已保存，下场面试生效。' : ''}
        </span>
        {result.error && (
          <span role="alert" className="text-meta text-error-foreground">
            {result.error}
          </span>
        )}
      </div>
    </form>
  );
}
