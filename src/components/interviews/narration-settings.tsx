'use client';
import { useActionState, useState } from 'react';
import { Check, Headphones, Square } from 'lucide-react';
import {
  narrationVoice,
  narrationSpeed,
  narrationUrl,
  voiceNames,
  type NarrationSettings,
  type NarrationResult,
} from '@/lib/narration';
import { Button } from '../ui/button';
import { useNarrationPlayer } from './use-narration-player';

const speedLabels = { slow: '慢速 · 0.85×', standard: '标准 · 1×', fast: '快速 · 1.2×' };
export function NarrationSettingsForm({
  initial,
  action,
}: {
  initial: NarrationSettings;
  action: (previous: NarrationResult, form: FormData) => Promise<NarrationResult>;
}) {
  const [values, setValues] = useState(initial);
  const [result, submit, pending] = useActionState(action, {});
  const { play, stop, playback } = useNarrationPlayer();
  const saved =
    result.saved &&
    result.saved.voice === values.voice &&
    result.saved.speed === values.speed &&
    result.saved.autoRead === values.autoRead;
  return (
    <form action={submit} className="grid gap-5">
      <fieldset className="grid gap-2" disabled={pending}>
        <legend className="text-body mb-2 font-medium">面试官音色</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {narrationVoice.options.map((voice) => {
            const selected = values.voice === voice;
            const url = narrationUrl({ kind: 'preview', voice, speed: values.speed });
            const active =
              playback?.url === url &&
              (playback.phase === 'loading' || playback.phase === 'playing');
            return (
              <div
                key={voice}
                className={
                  'rounded-item flex items-center gap-1 border px-3 py-2 ' +
                  (selected ? 'border-primary bg-primary-soft' : 'border-border')
                }
              >
                <label className="text-body flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-1.5">
                  <input
                    type="radio"
                    name="voice"
                    value={voice}
                    checked={selected}
                    onChange={() => setValues({ ...values, voice })}
                    className="accent-primary"
                  />
                  {voiceNames[voice]}
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={(active ? '停止试听' : '试听') + voiceNames[voice]}
                  onClick={() => (active ? stop() : play(url))}
                >
                  {active ? <Square aria-hidden /> : <Headphones aria-hidden />}
                  {active ? (playback.phase === 'loading' ? '准备中' : '停止') : '试听'}
                </Button>
              </div>
            );
          })}
        </div>
      </fieldset>
      <label className="text-body grid gap-2 font-medium">
        语速
        <select
          name="speed"
          disabled={pending}
          value={values.speed}
          onChange={(e) => {
            stop();
            setValues({ ...values, speed: narrationSpeed.parse(e.target.value) });
          }}
          className="border-input bg-background h-10 w-full rounded-lg border px-3 font-normal sm:max-w-xs"
        >
          {narrationSpeed.options.map((speed) => (
            <option key={speed} value={speed}>
              {speedLabels[speed]}
            </option>
          ))}
        </select>
      </label>
      <label className="border-border-subtle flex cursor-pointer items-center justify-between gap-4 border-t pt-4">
        <span className="grid gap-0.5">
          <span className="text-body font-medium">自动播题</span>
          <span className="text-meta text-muted-foreground">出现新问题或追问时自动朗读。</span>
        </span>
        <input
          type="checkbox"
          name="autoRead"
          checked={values.autoRead}
          disabled={pending}
          onChange={(e) => setValues({ ...values, autoRead: e.target.checked })}
          className="accent-primary size-5"
        />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? '保存中…' : '保存朗读设置'}
        </Button>
        <span role="status" className="text-meta text-muted-foreground">
          {saved && !pending && (
            <>
              <Check aria-hidden className="mr-1 inline size-4" />
              已保存到当前账号
            </>
          )}
        </span>
      </div>
      {(result.error || playback?.phase === 'error' || playback?.phase === 'blocked') && (
        <p role="alert" className="text-meta text-error-foreground">
          {result.error || '暂时无法试听，请再点一次试听。'}
        </p>
      )}
    </form>
  );
}
