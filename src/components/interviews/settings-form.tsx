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
import {
  roundLabels,
  sessionMinutes,
  sessionCount,
  sessionOptionsSchema,
  sessionReserveCount,
  type SessionOptions,
} from '@/lib/interview-session';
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
  sessionAreas,
  allowAdvanceReview = false,
  returning = false,
}: {
  initial: InterviewSettings;
  action: (previous: SettingsResult, form: FormData) => Promise<SettingsResult>;
  start?: { action: (form: FormData) => Promise<void>; label: string; secondary?: boolean };
  availableTopics?: number;
  returning?: boolean;
  allowAdvanceReview?: boolean;
  sessionAreas?: readonly { areaId: string; title: string; count: number }[];
}) {
  const [minutes, setMinutes] = useState<SessionOptions['minutes']>(undefined);
  const [round, setRound] = useState<SessionOptions['round']>('combined');
  const [areaId, setAreaId] = useState('');
  const sessionSetup = sessionAreas !== undefined;
  const roundArea = sessionAreas?.find((area) => area.areaId === areaId);
  const [values, setValues] = useState(initial);
  const [result, submit, pending] = useActionState(action, {});
  const dirty = hasUnsavedInterviewSettings(values, result.saved ?? initial);
  const saved = !!result.saved && !dirty;
  const preview =
    availableTopics === undefined ? values : limitInterviewSettings(values, availableTopics);
  const target = sessionCount({ round, minutes }, values);
  const specialtyCapacity =
    roundArea?.count ?? Math.max(0, ...(sessionAreas ?? []).map((a) => a.count));
  const count = Math.min(target, minutes === 15 ? specialtyCapacity : (availableTopics ?? target));
  const canExpand =
    (availableTopics ?? count) > count && sessionReserveCount({ round, minutes }) > 0;
  const fieldClass = 'border-input bg-background text-body h-10 w-full rounded-lg border px-3';
  const preferences = (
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
      {(!sessionSetup || !start) && preview.mainQuestionCount > 0 && (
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
  );
  return (
    <div className="@container grid gap-4">
      {sessionSetup && start ? (
        <details>
          <summary className="text-body w-fit cursor-pointer font-medium">
            {dirty ? '保存题量与追问偏好后开始' : '题量与追问偏好'}
          </summary>
          <div className="mt-3">{preferences}</div>
        </details>
      ) : (
        preferences
      )}
      {start && (
        <form action={start.action} className="grid gap-4">
          {sessionSetup && (
            <>
              <div className="grid gap-4 @[360px]:grid-cols-2">
                <label className="grid gap-2">
                  <span className="text-body font-medium">面试类型</span>
                  <select
                    className={fieldClass}
                    name="round"
                    value={round}
                    onChange={(event) => {
                      const option = sessionOptionsSchema.safeParse({ round: event.target.value });
                      if (option.success) setRound(option.data.round);
                    }}
                  >
                    {Object.entries(roundLabels).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-2">
                  <span className="text-body font-medium">本场时长</span>
                  <select
                    className={fieldClass}
                    name="minutes"
                    value={minutes ?? ''}
                    onChange={(event) => {
                      const val = event.target.value;
                      const option = sessionOptionsSchema.safeParse({
                        round: 'combined',
                        minutes: val ? Number(val) : undefined,
                      });
                      if (option.success) setMinutes(option.data.minutes);
                    }}
                  >
                    <option value="">按保存题量</option>
                    {Object.keys(sessionMinutes).map((value) => (
                      <option key={value} value={value}>
                        {value} 分钟
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {returning && round !== 'hr' && minutes !== 5 && (
                <label className="grid gap-2">
                  <span className="text-body font-medium">本场目标</span>
                  <select className={fieldClass} name="intent" defaultValue="expand">
                    <option value="expand">拓展新场景</option>
                    <option value="review">复练薄弱点</option>
                  </select>
                </label>
              )}
              {minutes === 15 && (
                <label className="grid gap-2">
                  <span className="text-body font-medium">专项方向</span>
                  <select
                    className={fieldClass}
                    name="areaId"
                    value={roundArea?.areaId ?? ''}
                    onChange={(e) => setAreaId(e.target.value)}
                  >
                    <option value="">自动选择</option>
                    {sessionAreas.map((area) => (
                      <option key={area.areaId} value={area.areaId}>
                        {area.title}（{area.count} 道可练）
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {count > 0 && (
                <p aria-live="polite" className="text-meta text-muted-foreground">
                  {minutes === undefined
                    ? '本场 ' + interviewPreview({ ...values, mainQuestionCount: count }, 'start')
                    : canExpand
                      ? '计划 ' + count + ' 道主问题 · 时间充足时可加题'
                      : count + ' 道主问题 · 最多回答 ' + count * (1 + values.maxFollowUps) + ' 次'}
                </p>
              )}
            </>
          )}
          {sessionSetup && allowAdvanceReview && (
            <label className="text-body flex items-center gap-2">
              <input type="checkbox" name="advanceReview" className="accent-primary size-4" />
              提前核对本场文字回答（会使用个人额度，中途退出也可能计费）
            </label>
          )}
          <SubmitButton
            size="lg"
            variant={start.secondary ? 'secondary' : 'primary'}
            disabled={pending || dirty || (sessionSetup && count === 0)}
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
