'use client';
import { Square, Volume2 } from 'lucide-react';
import { SettingsDialog } from '../common/settings-dialog';
import { NarrationSettingsForm } from './narration-settings';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { ClipTarget } from '@/lib/answer-clips';
import type { RoleArchetype } from '@/lib/role-archetype';
import { narrationUrl, type NarrationResult, type NarrationSettings } from '@/lib/narration';
import { stageButton } from '../common/stage-avatar';
import { Card } from '../ui/card';
import { AnswerForm, type PracticeGuide } from './answer-form';
import { InterviewMaterial } from './interview-material';
import { InterviewStage, type StageExchange } from './interview-stage';
import { useNarrationPlayer } from './use-narration-player';

export function SpokenQuestion({
  target,
  question,
  settings,
  answer,
  end,
  hasAnswers,
  skip,
  hint,
  hintLevel,
  guide,
  earlier = [],
  context,
  material,
  archetype,
  settingsAction,
}: {
  target: Omit<ClipTarget, 'clipId'>;
  question: string;
  settings: NarrationSettings;
  end: () => Promise<void>;
  hasAnswers: boolean;
  skip?: () => Promise<string>;
  hint?: (level: 1 | 2) => Promise<string>;
  hintLevel?: 1 | 2;
  guide?: PracticeGuide;
  answer: (previous: string, form: FormData) => Promise<string>;
  /** Earlier exchanges of this question (O1-24), shown above it on the stage. */
  earlier?: StageExchange[];
  /** Extra material above the answer box, such as a retake's original context. */
  context?: ReactNode;
  material?: string;
  archetype?: RoleArchetype;
  /** Saves narration settings from the stage without leaving the question (O1-19). */
  settingsAction: (previous: NarrationResult, form: FormData) => Promise<NarrationResult>;
}) {
  const { playback, play, stop } = useNarrationPlayer();
  const [capturing, setCapturing] = useState(false);
  const url = narrationUrl({
    kind: 'question',
    projectId: target.projectId,
    interviewId: target.interviewId,
    seq: String(target.seq),
  });
  const heard = 'preploop:spoken:' + target.interviewId + ':' + target.seq;
  const speak = useCallback(
    () =>
      play(url, () => {
        try {
          sessionStorage.setItem(heard, '1');
        } catch {
          /* Optional per-tab playback history. */
        }
      }),
    [url, heard, play],
  );
  useEffect(() => {
    if (!settings.autoRead) return;
    try {
      if (sessionStorage.getItem(heard)) return;
    } catch {
      /* Manual playback remains available. */
    }
    const timer = window.setTimeout(speak, 0);
    return () => window.clearTimeout(timer);
  }, [settings.autoRead, heard, speak]);
  const onCapture = useCallback(
    (active: boolean) => {
      if (active) stop();
      setCapturing(active);
    },
    [stop],
  );
  const active = playback?.phase === 'loading' || playback?.phase === 'playing';
  const phase =
    playback?.phase === 'playing' ? 'speaking' : playback?.phase === 'loading' ? 'loading' : 'none';
  const status =
    playback?.phase === 'loading'
      ? '准备朗读…'
      : playback?.phase === 'playing'
        ? '正在朗读题目'
        : playback?.phase === 'blocked'
          ? '浏览器需要你先点一次「朗读题目」'
          : playback?.phase === 'error'
            ? '暂时无法朗读，可以重试或直接作答'
            : capturing
              ? '正在听你回答'
              : '等你作答';

  return (
    <>
      <div
        className={
          material ? 'grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]' : undefined
        }
      >
        {material && <InterviewMaterial text={material} />}
        <InterviewStage
          earlier={earlier}
          question={question}
          phase={phase}
          status={status}
          controls={
            <>
              <button
                type="button"
                className={stageButton}
                disabled={capturing}
                onClick={() => (active ? stop() : speak())}
              >
                {active ? <Square aria-hidden /> : <Volume2 aria-hidden />}
                {playback?.phase === 'loading' ? '准备朗读…' : active ? '停止朗读' : '朗读题目'}
              </button>
              <SettingsDialog
                label="朗读设置"
                title="朗读设置"
                description="保存后，下一次朗读题目就会使用新的音色和语速。"
                appearance="stage"
              >
                <NarrationSettingsForm initial={settings} action={settingsAction} />
              </SettingsDialog>
            </>
          }
        />
      </div>
      <Card className="grid gap-4">
        {context}
        <AnswerForm
          target={target}
          action={answer}
          end={end}
          hasAnswers={hasAnswers}
          skip={skip}
          hint={hint}
          hintLevel={hintLevel}
          guide={guide}
          archetype={archetype}
          draftKey={'preploop:answer:' + target.interviewId + ':' + target.seq}
          onCapture={onCapture}
          onSubmitAnswer={stop}
        />
      </Card>
    </>
  );
}
