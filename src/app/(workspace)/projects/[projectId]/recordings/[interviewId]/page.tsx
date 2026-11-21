import { notFound } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { Card } from '@/components/ui/card';
import { SubmitButton } from '@/components/common/submit-button';
import { JobProgress } from '@/components/common/job-progress';
import { RefreshWhilePending } from '@/components/common/refresh-while-pending';
import { recordingIds, recordingPath } from '@/lib/recordings';
import { requireOwner } from '@/server/next/auth';
import { recordingView, retryRecording } from '@/server/services/recordings';

const steps: Record<string, string> = {
  start: '等待处理录音',
  normalize: '正在准备音频',
  submit: '正在提交语音服务',
  transcribe: '等待语音服务返回结果',
  raw_ready: '原始转写已保存',
};
const reasons: Record<string, string> = {
  ffmpeg_missing: '后台缺少音频转换工具。安装 FFmpeg 后可以重试。',
  normalized_too_large: '解码后的音频超过大小上限，请缩短录音后重新上传。',
  invalid_recording: '无法解码这段音频，请检查文件或换一种格式上传。',
  asr_rejected: '语音服务未接受这段录音，请检查服务配置后重试。',
  asr_submission_unknown: '提交时连接中断，需核对服务商记录，以免重复转写。',
  asr_failed: '语音服务未能转写这份文件，请检查原录音。',
  speech_config_changed: '请恢复上传时使用的语音服务配置后重试。',
};
function time(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}
export default async function RecordingPage({
  params,
}: PageProps<'/projects/[projectId]/recordings/[interviewId]'>) {
  const ctx = await requireOwner();
  const ids = recordingIds.safeParse(await params);
  if (!ids.success) notFound();
  const { projectId, interviewId } = ids.data;
  const view = await recordingView(ctx, projectId, interviewId);
  if (!view) notFound();
  async function retry() {
    'use server';
    const owner = await requireOwner();
    await retryRecording(owner, projectId, interviewId);
    revalidatePath(recordingPath(projectId, interviewId));
  }
  const { job, ready, speech } = view;
  const status = ready ? 'awaiting_user' : job.status;
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-4">
      <header className="grid gap-1">
        <p className="text-meta text-muted-foreground">{view.projectTitle}</p>
        <h1 className="text-heading font-semibold">录音转写</h1>
      </header>
      <Card className="grid gap-4">
        <h2 className="text-title font-semibold">原始录音</h2>
        <audio
          controls
          preload="metadata"
          aria-label="播放原始录音"
          className="w-full"
          src={'/api/media/' + view.assetId}
        />
        {status === 'failed' ? (
          <JobProgress
            status="failed"
            step={steps[job.step] ?? '录音转写'}
            reason={reasons[job.lastError ?? ''] ?? '录音已保留，后台暂时未能完成处理。'}
            action={
              view.canRetry && (
                <form action={retry}>
                  <SubmitButton size="sm" variant="secondary" pendingLabel="正在恢复…">
                    重试处理
                  </SubmitButton>
                </form>
              )
            }
          />
        ) : (
          <JobProgress
            status={job.step === 'transcribe' && status === 'queued' ? 'running' : status}
            step={steps[ready ? 'raw_ready' : job.step] ?? '处理录音'}
          />
        )}
        {!ready && (status === 'running' || status === 'queued') && <RefreshWhilePending />}
      </Card>
      {ready && (
        <Card className="grid gap-4">
          <header className="grid gap-1">
            <h2 className="text-title font-semibold">原始转写</h2>
            <p className="text-meta text-muted-foreground">
              {speech.length} 段发言 · 说话人身份待确认
            </p>
          </header>
          {speech.length ? (
            <ol className="divide-border-subtle divide-y">
              {speech.map((u) => (
                <li key={u.seq} className="grid gap-1.5 py-3">
                  <div className="text-caption text-muted-foreground flex flex-wrap items-center gap-3">
                    <span>
                      {u.speakerLabel === null ? '说话人未区分' : '说话人 ' + u.speakerLabel}
                    </span>
                    {u.timingPrecision !== 'none' && u.startMs !== null && u.endMs !== null && (
                      <span className="tabular-nums">
                        {time(u.startMs)}–{time(u.endMs)}
                        {u.timingPrecision === 'chunk' ? ' · 分块范围' : ''}
                      </span>
                    )}
                  </div>
                  <p className="text-body leading-relaxed wrap-anywhere whitespace-pre-wrap">
                    {u.text}
                  </p>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-body text-muted-foreground">这段录音没有识别出发言。</p>
          )}
        </Card>
      )}
    </div>
  );
}
