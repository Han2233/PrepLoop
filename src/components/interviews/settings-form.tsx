'use client';

import { useActionState, useState, useTransition } from 'react';
import { Mic, Minus, Plus } from 'lucide-react';
import { SubmitButton } from '@/components/common/submit-button';
import {
  interviewPreview,
  limitInterviewSettings,
  mainQuestionRange,
  followUpRange,
  type InterviewSettings,
  type SettingsResult,
} from '@/lib/interviews';
import { sessionCount, sessionReserveCount, type SessionOptions } from '@/lib/interview-session';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';

export type LobbyRound = SessionOptions['round'] | 'project_deep_dive';
export type InterviewerPressure = 'gentle' | 'standard' | 'stress';

const roundOptions: readonly { value: LobbyRound; label: string; hint: string }[] = [
  { value: 'combined', label: '综合面', hint: '全面考察岗位核心能力' },
  { value: 'project_deep_dive', label: '简历项目深挖', hint: '围绕项目经历连环追问' },
  { value: 'professional', label: '专业技术面', hint: '聚焦核心原理与实战方案' },
  { value: 'manager', label: '业务主管面', hint: '关注业务取舍与推进结果' },
  { value: 'hr', label: 'HR 初面', hint: '沟通协作、动机与职业规划' },
];

const durationOptions: readonly { value: SessionOptions['minutes']; label: string }[] = [
  { value: 5, label: '5 分钟' },
  { value: 15, label: '15 分钟' },
  { value: 30, label: '30 分钟' },
  { value: 45, label: '45 分钟' },
  { value: undefined, label: '自定义题量' },
];

const pressureOptions: readonly { value: InterviewerPressure; label: string; hint: string }[] = [
  { value: 'gentle', label: '温和引导', hint: '循序渐进，适度提示方向' },
  { value: 'standard', label: '标准大厂', hint: '结构严谨，围绕要点追问' },
  { value: 'stress', label: '压力深挖', hint: '直击边界条件与反例质疑' },
];

const intentOptions = [
  { value: 'expand', label: '拓展新场景' },
  { value: 'review', label: '复练薄弱点' },
] as const;

const stepperFields = [
  { name: 'mainQuestionCount', label: '主问题数', unit: '道', range: mainQuestionRange },
  { name: 'maxFollowUps', label: '每题最多追问', unit: '次', range: followUpRange },
] as const;

export function hasUnsavedInterviewSettings(draft: InterviewSettings, saved: InterviewSettings) {
  return (
    draft.mainQuestionCount !== saved.mainQuestionCount || draft.maxFollowUps !== saved.maxFollowUps
  );
}

function pillClass(selected: boolean) {
  return cn(
    'rounded-full border px-3.5 py-1.5 text-meta font-medium transition-colors',
    selected
      ? 'border-primary bg-primary-soft text-primary-soft-foreground ring-selection-ring ring-2 font-semibold'
      : 'border-border bg-card text-foreground hover:border-border-strong hover:bg-muted',
  );
}

function StepperControl({
  label,
  value,
  unit,
  min,
  max,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  unit: string;
  min: number;
  max: number;
  disabled?: boolean;
  onChange: (next: number) => void;
}) {
  return (
    <div className="bg-muted/60 border-border rounded-item flex items-center justify-between gap-3 border px-3.5 py-2.5">
      <div className="grid gap-0.5">
        <span className="text-meta font-medium">{label}</span>
        <span className="text-caption text-muted-foreground tabular-nums">
          {value === 0 ? '0 次（关闭追问）' : value + ' ' + unit}
        </span>
      </div>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          aria-label={'减少' + label}
          disabled={disabled || value <= min}
          onClick={() => onChange(Math.max(min, value - 1))}
          className="bg-card border-border hover:bg-muted text-foreground grid size-8 place-items-center rounded-full border disabled:opacity-40"
        >
          <Minus aria-hidden className="size-3.5" />
        </button>
        <span className="text-body w-8 text-center font-semibold tabular-nums">{value}</span>
        <button
          type="button"
          aria-label={'增加' + label}
          disabled={disabled || value >= max}
          onClick={() => onChange(Math.min(max, value + 1))}
          className="bg-card border-border hover:bg-muted text-foreground grid size-8 place-items-center rounded-full border disabled:opacity-40"
        >
          <Plus aria-hidden className="size-3.5" />
        </button>
      </div>
    </div>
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
  initialRound = 'combined',
}: {
  initial: InterviewSettings;
  action: (previous: SettingsResult, form: FormData) => Promise<SettingsResult>;
  start?: { action: (form: FormData) => Promise<void>; label: string; secondary?: boolean };
  availableTopics?: number;
  returning?: boolean;
  allowAdvanceReview?: boolean;
  sessionAreas?: readonly { areaId: string; title: string; count: number }[];
  initialRound?: LobbyRound;
}) {
  const [minutes, setMinutes] = useState<SessionOptions['minutes']>(undefined);
  const [round, setRound] = useState<LobbyRound>(initialRound);
  const [pressure, setPressure] = useState<InterviewerPressure>('standard');
  const [intent, setIntent] = useState<'expand' | 'review'>('expand');
  const [areaId, setAreaId] = useState('');
  const sessionSetup = sessionAreas !== undefined;
  const roundArea = sessionAreas?.find((area) => area.areaId === areaId);
  const [values, setValues] = useState(initial);
  const [result, submitSettings, pending] = useActionState(action, {});
  const [savingDefault, startSavingDefault] = useTransition();
  const [inlineSaved, setInlineSaved] = useState(false);
  const [inlineError, setInlineError] = useState('');

  const dirty = hasUnsavedInterviewSettings(values, result.saved ?? initial);
  const saved = (!!result.saved || inlineSaved) && !dirty;
  const preview =
    availableTopics === undefined ? values : limitInterviewSettings(values, availableTopics);
  const sessionRound: SessionOptions['round'] =
    round === 'project_deep_dive' ? 'professional' : round;
  const target = sessionCount({ round: sessionRound, minutes }, values);
  const specialtyCapacity =
    roundArea?.count ?? Math.max(0, ...(sessionAreas ?? []).map((a) => a.count));
  const count = Math.min(target, minutes === 15 ? specialtyCapacity : (availableTopics ?? target));
  const canExpand =
    (availableTopics ?? count) > count && sessionReserveCount({ round: sessionRound, minutes }) > 0;

  function saveDefaultsInline() {
    setInlineError('');
    setInlineSaved(false);
    const formData = new FormData();
    formData.set('mainQuestionCount', String(values.mainQuestionCount));
    formData.set('maxFollowUps', String(values.maxFollowUps));
    startSavingDefault(async () => {
      try {
        const next = await action({}, formData);
        if (next.error) setInlineError(next.error);
        else setInlineSaved(true);
      } catch {
        setInlineError('保存默认设置失败，请重试。');
      }
    });
  }

  const stepperGrid = (
    <div className="grid gap-3 @[360px]:grid-cols-2">
      {stepperFields.map(({ name, label, unit, range }) => (
        <div key={name}>
          <input type="hidden" name={name} value={values[name]} />
          <StepperControl
            label={label}
            value={values[name]}
            unit={unit}
            min={range.min}
            max={range.max}
            disabled={pending || savingDefault}
            onChange={(next) => {
              setInlineSaved(false);
              setValues({ ...values, [name]: next });
            }}
          />
        </div>
      ))}
    </div>
  );

  // Account settings mode (no start action): single form saving account defaults.
  if (!start) {
    return (
      <form action={submitSettings} className="@container grid gap-4">
        {stepperGrid}
        {preview.mainQuestionCount > 0 && (
          <p aria-live="polite" className="text-meta text-muted-foreground">
            {availableTopics !== undefined && '本场 '}
            {interviewPreview(preview, availableTopics === undefined ? 'settings' : 'start')}
            {preview.mainQuestionCount < values.mainQuestionCount
              ? '。按本项目已备好的考点出题，保留你的设置。'
              : '。按主问题 3 分钟、追问 1 分钟估算，不限时。'}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="sm" variant="primary" disabled={pending} aria-busy={pending}>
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

  // Unified modern lobby form: one form, zero save-lock friction.
  return (
    <form action={start.action} className="@container grid gap-5">
      {sessionSetup && (
        <>
          <input type="hidden" name="round" value={round} />
          <input type="hidden" name="minutes" value={minutes ?? ''} />
          <input type="hidden" name="durationMinutes" value={minutes ?? ''} />
          <input type="hidden" name="pressure" value={pressure} />

          <fieldset className="grid gap-2">
            <legend className="text-meta text-muted-foreground font-semibold">面试模式</legend>
            <div className="flex flex-wrap gap-2">
              {roundOptions.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={round === option.value}
                  title={option.hint}
                  onClick={() => setRound(option.value)}
                  className={pillClass(round === option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="grid gap-2">
            <legend className="text-meta text-muted-foreground font-semibold">本场时长</legend>
            <div className="flex flex-wrap gap-2">
              {durationOptions.map((option) => (
                <button
                  key={option.label}
                  type="button"
                  aria-pressed={minutes === option.value}
                  onClick={() => setMinutes(option.value)}
                  className={pillClass(minutes === option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="grid gap-2">
            <legend className="text-meta text-muted-foreground font-semibold">面试官风格</legend>
            <div className="flex flex-wrap gap-2">
              {pressureOptions.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={pressure === option.value}
                  title={option.hint}
                  onClick={() => setPressure(option.value)}
                  className={pillClass(pressure === option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </fieldset>
        </>
      )}

      {(!sessionSetup || minutes === undefined) && (
        <div className="grid gap-2.5">
          {stepperGrid}
          {dirty && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={savingDefault}
                onClick={saveDefaultsInline}
              >
                {savingDefault ? '保存中…' : '设为账号默认题量'}
              </Button>
              {inlineError && (
                <span role="alert" className="text-caption text-error-foreground">
                  {inlineError}
                </span>
              )}
            </div>
          )}
          {inlineSaved && !dirty && (
            <span role="status" className="text-caption text-muted-foreground">
              已保存为默认题量。
            </span>
          )}
        </div>
      )}

      {sessionSetup && returning && round !== 'hr' && minutes !== 5 && (
        <fieldset className="grid gap-2">
          <legend className="text-meta text-muted-foreground font-semibold">本场目标</legend>
          <input type="hidden" name="intent" value={intent} />
          <div className="flex flex-wrap gap-2">
            {intentOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={intent === option.value}
                onClick={() => setIntent(option.value)}
                className={pillClass(intent === option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {sessionSetup && minutes === 15 && sessionAreas.length > 0 && (
        <fieldset className="grid gap-2">
          <legend className="text-meta text-muted-foreground font-semibold">专项方向</legend>
          <input type="hidden" name="areaId" value={roundArea?.areaId ?? ''} />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={!roundArea}
              onClick={() => setAreaId('')}
              className={pillClass(!roundArea)}
            >
              自动选择
            </button>
            {sessionAreas.map((area) => (
              <button
                key={area.areaId}
                type="button"
                aria-pressed={roundArea?.areaId === area.areaId}
                onClick={() => setAreaId(area.areaId)}
                className={pillClass(roundArea?.areaId === area.areaId)}
              >
                {area.title}（{area.count} 题）
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {sessionSetup
        ? count > 0 && (
            <p aria-live="polite" className="text-meta text-muted-foreground tabular-nums">
              {minutes === undefined
                ? '本场 ' + interviewPreview({ ...values, mainQuestionCount: count }, 'start')
                : canExpand
                  ? '计划 ' + count + ' 道主问题 · 时间充足时可加题'
                  : count + ' 道主问题 · 最多回答 ' + count * (1 + values.maxFollowUps) + ' 次'}
            </p>
          )
        : preview.mainQuestionCount > 0 && (
            <p aria-live="polite" className="text-meta text-muted-foreground tabular-nums">
              {availableTopics !== undefined && '本场 '}
              {interviewPreview(preview, availableTopics === undefined ? 'settings' : 'start')}
            </p>
          )}

      {sessionSetup && allowAdvanceReview && (
        <label className="text-meta text-muted-foreground flex items-center gap-2">
          <input type="checkbox" name="advanceReview" className="accent-primary size-4" />
          提前核对本场文字回答（会使用个人额度，中途退出也可能计费）
        </label>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton
          size="lg"
          variant={start.secondary ? 'secondary' : 'primary'}
          disabled={sessionSetup && count === 0}
          pendingLabel="正在开始…"
        >
          <Mic aria-hidden />
          {start.label}
        </SubmitButton>
      </div>
    </form>
  );
}
