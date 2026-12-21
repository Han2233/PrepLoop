'use client';

import { useActionState, useState } from 'react';
import { Mic } from 'lucide-react';
import { SubmitButton } from '@/components/common/submit-button';
import {
  interviewPreview,
  limitInterviewSettings,
  mainQuestionRange,
  followUpRange,
  type InterviewSettings,
  type SettingsResult,
} from '@/lib/interviews';
import { Button } from '../ui/button';

const fields = [
  { name: 'mainQuestionCount', label: '主问题数', unit: '道', range: mainQuestionRange },
  { name: 'maxFollowUps', label: '每题最多追问', unit: '次', range: followUpRange },
] as const;

export function hasUnsavedInterviewSettings(draft: InterviewSettings, saved: InterviewSettings) {
  return (
    draft.mainQuestionCount !== saved.mainQuestionCount || draft.maxFollowUps !== saved.maxFollowUps
  );
}

export function InterviewSettingsForm({
  initial,
  action,
  start,
  availableTopics,
}: {
  initial: InterviewSettings;
  action: (previous: SettingsResult, form: FormData) => Promise<SettingsResult>;
  start?: { action: () => Promise<void>; label: string; secondary?: boolean };
  availableTopics?: number;
}) {
  const [values, setValues] = useState(initial);
  const [result, submit, pending] = useActionState(action, {});
  const dirty = hasUnsavedInterviewSettings(values, result.saved ?? initial);
  const saved = !!result.saved && !dirty;
  const preview =
    availableTopics === undefined ? values : limitInterviewSettings(values, availableTopics);
  return (
    <div className="grid gap-4">
      <form action={submit} className="@container grid gap-4">
        <div className="grid gap-4 @[360px]:grid-cols-2">
          {fields.map(({ name, label, unit, range }) => (
            <label key={name} className="grid min-w-0 gap-2">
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
        {preview.mainQuestionCount > 0 && (
          <p aria-live="polite" className="text-meta text-muted-foreground">
            {availableTopics !== undefined && '本场 '}
            {interviewPreview(preview, availableTopics === undefined ? 'settings' : 'start')}
            {preview.mainQuestionCount < values.mainQuestionCount
              ? '。按本项目已备好的考点出题，保留你的设置。'
              : !start && '。按主问题 3 分钟、追问 1 分钟估算，不限时。'}
          </p>
        )}
        {(!start || dirty || pending || saved || result.error) && (
          <div className="flex flex-wrap items-center gap-3">
            {(!start || dirty || pending) && (
              <Button
                type="submit"
                size="sm"
                variant="primary"
                disabled={pending || (!!start && !dirty)}
                aria-busy={pending}
              >
                {pending ? '保存中…' : '保存设置'}
              </Button>
            )}
            <span role="status" className="text-meta text-muted-foreground">
              {!pending && saved
                ? '设置已保存，下场面试生效。'
                : start && dirty && !pending
                  ? '保存设置后即可开始。'
                  : ''}
            </span>
            {result.error && (
              <span role="alert" className="text-meta text-error-foreground">
                {result.error}
              </span>
            )}
          </div>
        )}
      </form>
      {start && (
        <form action={start.action}>
          <SubmitButton
            size="lg"
            variant={start.secondary ? 'secondary' : 'primary'}
            disabled={pending || dirty}
            pendingLabel="正在开始…"
          >
            <Mic aria-hidden />
            {start.label}
          </SubmitButton>
        </form>
      )}
    </div>
  );
}
