'use client';
import { useEffect, useRef, useState } from 'react';
import { Mic, RotateCcw, Square } from 'lucide-react';
import { clipPath, clipResult, type ClipTarget } from '@/lib/answer-clips';
import { startAnswerRecording } from '@/lib/answer-recording';
import { answerLimit } from '@/lib/interviews';
import { Button } from '../ui/button';

type Phase = 'idle' | 'requesting' | 'recording' | 'uploading' | 'pending' | 'ready' | 'error';
export type RecordingState = { phase: 'idle' | 'working' | 'ready'; atRisk: boolean };

/** The recording can only be recovered on return after its upload is acknowledged. */
export function recordingAtRisk(phase: Phase, hasUnsavedWav: boolean) {
  return phase === 'requesting' || phase === 'recording' || phase === 'uploading' || hasUnsavedWav;
}

type Target = Omit<ClipTarget, 'clipId'>;
export function VoiceAnswer({
  target,
  draftKey,
  disabled,
  onRecording,
  onCapture,
  onClipChange,
}: {
  target: Target;
  draftKey: string;
  disabled: boolean;
  onRecording: (state: RecordingState) => void;
  onCapture: (active: boolean) => void;
  onClipChange?: () => void;
}) {
  const key = draftKey + ':clip';
  const [clipId, setClipId] = useState(() => {
    try {
      return sessionStorage.getItem(key) ?? '';
    } catch {
      return '';
    }
  });
  const [phase, setPhase] = useState<Phase>(clipId ? 'pending' : 'idle');
  const [asset, setAsset] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const generation = useRef({ version: 0 }),
    capture = useRef<Awaited<ReturnType<typeof startAnswerRecording>> | null>(null);
  const put = useRef<AbortController | null>(null);
  const wav = useRef<Blob | null>(null);
  const [retry, setRetry] = useState(Boolean(clipId));
  const endpoint = clipId ? clipPath({ ...target, clipId }) : '';
  useEffect(() => {
    const lifecycle = generation.current;
    return () => {
      lifecycle.version++;
      capture.current?.cancel();
      put.current?.abort();
      onCapture(false);
    };
  }, [onCapture]);
  useEffect(() => {
    onRecording({
      phase:
        phase === 'ready' || phase === 'idle'
          ? phase
          : phase === 'error' && !clipId
            ? 'idle'
            : 'working',
      atRisk: recordingAtRisk(phase, Boolean(wav.current)),
    });
  }, [phase, clipId, onRecording]);
  useEffect(() => {
    if (phase !== 'recording') return;
    const start = Date.now();
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 500);
    return () => clearInterval(timer);
  }, [phase]);
  useEffect(() => {
    if (phase !== 'pending') return;
    let active = true,
      timer: ReturnType<typeof setTimeout>;
    const abort = new AbortController();
    async function poll() {
      try {
        const res = await fetch(endpoint, { cache: 'no-store', signal: abort.signal });
        if (!res.ok) {
          if (res.status === 404 && active) setRetry(false);
          throw new Error((await res.json()).error || '查询转写失败，请重试。');
        }
        const result = clipResult.parse(await res.json());
        if (!active) return;
        setAsset(result.assetId);
        if (result.status === 'pending') {
          timer = setTimeout(poll, 1500);
          return;
        }
        if (result.status === 'failed') {
          setRetry(false);
          throw new Error('这段录音未能完成转写，可以重新录制或使用文字回答。');
        }
        let value = result.text;
        try {
          value = sessionStorage.getItem(key + ':' + clipId) ?? value;
        } catch {
          /* Browser storage is optional. */
        }
        setText(value);
        setPhase('ready');
      } catch (e) {
        if (active) {
          setError(e instanceof Error ? e.message : '查询转写失败。');
          setPhase('error');
        }
      }
    }
    void poll();
    return () => {
      active = false;
      abort.abort();
      clearTimeout(timer);
    };
  }, [phase, endpoint, key, clipId]);
  async function record() {
    const current = ++generation.current.version;
    setError('');
    setConfirmDiscard(false);
    onCapture(true);
    setPhase('requesting');
    setElapsed(0);
    try {
      const mic = await startAnswerRecording();
      if (current !== generation.current.version) {
        mic.cancel();
        return;
      }
      capture.current = mic;
      setAsset('');
      setClipId('');
      wav.current = null;
      setRetry(false);
      try {
        sessionStorage.removeItem(key);
        onClipChange?.();
      } catch {
        /* Browser storage is optional. */
      }
      setPhase('recording');
    } catch (e) {
      if (current === generation.current.version) {
        setError(
          e instanceof DOMException && e.name === 'NotAllowedError'
            ? '麦克风权限未开启。请在浏览器中允许录音，或使用文字回答。'
            : e instanceof DOMException
              ? '无法使用麦克风，请检查设备后重试。'
              : e instanceof Error
                ? e.message
                : '无法开始录音。',
        );
        onCapture(false);
        setPhase('error');
      }
    }
  }
  async function upload(id: string, data: Blob, current: number) {
    setPhase('uploading');
    setError('');
    setRetry(true);
    const controller = new AbortController();
    put.current = controller;
    try {
      const res = await fetch(clipPath({ ...target, clipId: id }), {
        method: 'PUT',
        headers: { 'Content-Type': 'audio/wav', 'x-recording-consent': 'true' },
        body: data,
        signal: controller.signal,
      });
      if (!res.ok) throw new Error((await res.json()).error || '上传失败，请重试。');
      clipResult.parse(await res.json());
      if (current !== generation.current.version) return;
      wav.current = null;
      setPhase('pending');
    } finally {
      if (put.current === controller) put.current = null;
    }
  }
  async function finish() {
    if (!capture.current) return;
    const current = generation.current.version;
    const mic = capture.current;
    capture.current = null;
    setConfirmDiscard(false);
    setPhase('uploading');
    try {
      const data = await mic.finish();
      if (current !== generation.current.version) return;
      onCapture(false);
      const id = crypto.randomUUID();
      setClipId(id);
      wav.current = data;
      try {
        sessionStorage.setItem(key, id);
        onClipChange?.();
      } catch {
        /* Browser storage is optional. */
      }
      await upload(id, data, current);
    } catch (e) {
      if (current === generation.current.version) {
        onCapture(false);
        setError(
          e instanceof Error && !(e instanceof DOMException)
            ? e.message
            : '未能读取录音，请重新录制。',
        );
        setPhase('error');
      }
    }
  }
  async function resume() {
    if (!wav.current) {
      setError('');
      setPhase('pending');
      return;
    }
    const current = generation.current.version;
    try {
      await upload(clipId, wav.current, current);
    } catch {
      if (current === generation.current.version) {
        setError('录音上传失败，请重试。');
        setPhase('error');
      }
    }
  }
  function confirmDiscardRecording() {
    generation.current.version++;
    capture.current?.cancel();
    capture.current = null;
    put.current?.abort();
    wav.current = null;
    onCapture(false);
    try {
      sessionStorage.removeItem(key);
      if (clipId) sessionStorage.removeItem(key + ':' + clipId);
      onClipChange?.();
    } catch {
      /* Browser storage is optional. */
    }
    setAsset('');
    setClipId('');
    setText('');
    setError('');
    setRetry(false);
    setConfirmDiscard(false);
    setPhase('idle');
  }
  const canDiscard =
    phase === 'ready' ||
    recordingAtRisk(phase, Boolean(clipId && retry && !asset && phase === 'error'));
  return (
    <div className="grid gap-3" aria-live="polite">
      {phase === 'idle' && (
        <p className="text-meta text-muted-foreground">
          点击「回答完毕」后，录音将保存并发送给语音服务转写。你可以试听、校对，再提交回答。
        </p>
      )}
      {phase === 'recording' && (
        <div className="text-body flex items-center gap-2">
          <Mic aria-hidden className="text-primary size-4" />
          正在录音{' '}
          <span className="text-meta tabular-nums">
            {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}
          </span>
        </div>
      )}
      {['requesting', 'uploading', 'pending'].includes(phase) && (
        <p role="status" className="text-meta text-muted-foreground">
          {phase === 'requesting'
            ? '正在打开麦克风…'
            : phase === 'uploading'
              ? '正在保存录音…'
              : '正在转写回答…'}
        </p>
      )}
      {phase === 'error' && (
        <p role="alert" className="text-meta text-error-foreground">
          {error}
        </p>
      )}
      {asset && (
        <audio
          aria-label="试听回答录音"
          controls
          preload="metadata"
          className="w-full"
          src={'/api/media/' + asset}
        />
      )}
      {phase === 'ready' && (
        <>
          <input type="hidden" name="clipId" value={clipId} />
          <label htmlFor="voice-transcript" className="text-body font-semibold">
            校对转写
          </label>
          <textarea
            required
            id="voice-transcript"
            name="answer"
            rows={4}
            readOnly={disabled}
            maxLength={answerLimit}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              try {
                sessionStorage.setItem(key + ':' + clipId, e.target.value);
              } catch {
                /* Browser storage is optional. */
              }
            }}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !e.nativeEvent.isComposing) {
                if (disabled) return;
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            className="border-input bg-background text-body w-full resize-y rounded-lg border p-3 leading-relaxed"
            placeholder="未识别到文字，可以补写回答或重新录制。"
          />
          {text.length > answerLimit && (
            <p className="text-meta text-error-foreground">请将回答缩短到 8000 字以内。</p>
          )}
        </>
      )}
      {confirmDiscard && canDiscard ? (
        <div
          role="status"
          className="bg-muted rounded-item flex flex-wrap items-center justify-between gap-2 px-3 py-2"
        >
          <p className="text-meta text-muted-foreground">
            放弃这段录音？你仍可以重新录制或改用文字回答。
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={disabled}
              onClick={confirmDiscardRecording}
            >
              确认放弃
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={disabled}
              onClick={() => setConfirmDiscard(false)}
            >
              保留录音
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {['idle', 'ready', 'error'].includes(phase) && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={disabled}
              onClick={record}
            >
              <Mic aria-hidden />
              {phase === 'idle' ? '开始录音' : '重新录制'}
            </Button>
          )}
          {phase === 'recording' && (
            <Button type="button" onClick={finish}>
              <Square aria-hidden />
              回答完毕
            </Button>
          )}
          {phase === 'error' && retry && clipId && (
            <Button type="button" variant="secondary" size="sm" onClick={resume}>
              <RotateCcw aria-hidden />
              重试转写
            </Button>
          )}
          {canDiscard && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={disabled}
              onClick={() => setConfirmDiscard(true)}
            >
              放弃这段录音
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
