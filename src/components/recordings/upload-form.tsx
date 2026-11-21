'use client';
import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { FileAudio, Upload } from 'lucide-react';
import { recordingPath, recordingTypes } from '@/lib/recordings';
import { Button } from '../ui/button';

export function RecordingUploadForm({
  projectId,
  maxBytes,
}: {
  projectId: string;
  maxBytes: number;
}) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef('');
  async function upload(event: FormEvent) {
    event.preventDefault();
    if (!file || !consent || busy) return;
    setError('');
    const ext = file.name.split('.').at(-1)?.toLowerCase() ?? '';
    if (!Object.hasOwn(recordingTypes, ext)) {
      setError('请选择下方支持的音频格式。');
      return;
    }
    if (file.size === 0 || file.size > maxBytes) {
      setError('文件为空或超过大小上限。');
      return;
    }
    requestId.current ||= crypto.randomUUID();
    const path = recordingPath(projectId, requestId.current);
    setBusy(true);
    try {
      const res = await fetch('/api' + path, {
        method: 'PUT',
        headers: {
          'Content-Type': recordingTypes[ext as keyof typeof recordingTypes],
          'X-Recording-Consent': 'true',
        },
        body: file,
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error ?? '未能保存录音，请重试。');
      }
      if (res.status !== 202 || (await res.json()).interviewId !== requestId.current)
        throw new Error('未能确认转写任务，请重试。');
      router.push(path);
    } catch (e) {
      setError(
        e instanceof TypeError
          ? '连接中断，请重试上传。'
          : e instanceof Error
            ? e.message
            : '上传失败。',
      );
      setBusy(false);
    }
  }
  return (
    <form className="grid gap-5" onSubmit={upload}>
      <div className="grid gap-2">
        <label htmlFor="recording-file" className="text-body flex items-center gap-2 font-semibold">
          <FileAudio aria-hidden className="text-primary size-5" />
          录音文件
        </label>
        <input
          id="recording-file"
          type="file"
          required
          disabled={busy}
          accept={Object.keys(recordingTypes)
            .map((ext) => '.' + ext)
            .join(',')}
          onChange={(e) => {
            requestId.current = '';
            setFile(e.target.files?.[0] ?? null);
            setError('');
          }}
          className="border-input text-body file:bg-muted file:text-foreground w-full rounded-lg border p-3 file:mr-3 file:rounded-full file:border-0 file:px-3 file:py-1"
        />
        <p className="text-caption text-muted-foreground">
          MP3、M4A、WAV、Ogg、WebM 或 FLAC，最大 {Math.floor(maxBytes / 1048576)} MiB。
        </p>
      </div>
      <label className="text-body flex items-start gap-2">
        <input
          type="checkbox"
          className="accent-primary mt-1"
          checked={consent}
          disabled={busy}
          required
          onChange={(event) => setConsent(event.target.checked)}
        />
        我有权上传这段录音，并同意发送给语音服务进行转写。
      </label>
      {error && (
        <p role="alert" className="text-meta text-error-foreground">
          {error}
        </p>
      )}
      <div>
        <Button type="submit" disabled={!file || !consent || busy} aria-busy={busy}>
          <Upload aria-hidden />
          {busy ? '正在上传，请保持页面打开…' : '上传并转写'}
        </Button>
      </div>
    </form>
  );
}
