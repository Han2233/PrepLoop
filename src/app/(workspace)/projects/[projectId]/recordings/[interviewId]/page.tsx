import { PageHeader } from '@/components/common/page-header';
import { PencilLine } from 'lucide-react';
import Link from 'next/link';
import { z } from 'zod';
import { TranscriptEditor } from '@/components/recordings/transcript-editor';
import { Button } from '@/components/ui/button';
import { partLabels, roleLabels, timeLabel } from '@/lib/transcript-correction';
import { reviewPath } from '@/lib/review-detail';
import { CorrectionError } from '@/server/domain/transcript-correction';
import { publicError } from '@/server/errors';
import { confirmCorrection, retryCorrectionReview } from '@/server/services/transcript-correction';
import { notFound, redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { Card } from '@/components/ui/card';
import { SubmitButton } from '@/components/common/submit-button';
import { JobProgress } from '@/components/common/job-progress';
import { QueueNote } from '@/app/(workspace)/queue-note';
import { RefreshWhilePending } from '@/components/common/refresh-while-pending';
import { recordingIds, recordingPath, uploadRecordingPath } from '@/lib/recordings';
import { requireOwner } from '@/server/next/auth';
import { recordingView, retryRecording } from '@/server/services/recordings';

const steps: Record<string, string> = {
  start: '等待处理录音',
  normalize: '正在准备音频',
  submit: '正在提交语音服务',
  transcribe: '等待语音服务返回结果',
  raw_ready: '原始转写已保存',
  confirmed: '转写已确认',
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
export default async function RecordingPage({
  params,
  searchParams,
}: PageProps<'/projects/[projectId]/recordings/[interviewId]'>) {
  const ctx = await requireOwner();
  const ids = recordingIds.safeParse(await params);
  if (!ids.success) notFound();
  const { projectId, interviewId } = ids.data;
  const query = await searchParams;
  const versionParam = z.uuid().optional().safeParse(query.version);
  if (!versionParam.success) notFound();
  const view = await recordingView(ctx, projectId, interviewId, versionParam.data);
  if (!view) notFound();
  async function retry() {
    'use server';
    const owner = await requireOwner();
    await retryRecording(owner, projectId, interviewId);
    revalidatePath(recordingPath(projectId, interviewId));
  }
  const { job, version } = view;
  const { status, waitToken } = job;
  const path = recordingPath(projectId, interviewId);
  const baseId = version?.revisionId;
  const selectedPath = path + '?version=' + baseId;
  const canEdit =
    version?.latest && version.rows.length > 0 && (!version.raw || status === 'awaiting_user');
  const noSpeech = version?.latest && version.raw && version.rows.length === 0;
  const editing = canEdit && query.edit === '1';
  async function save(_previous: string, form: FormData) {
    'use server';
    const owner = await requireOwner();
    if (!baseId) notFound();
    let id: string;
    try {
      id = await confirmCorrection(
        owner,
        projectId,
        interviewId,
        baseId,
        JSON.parse(String(form.get('rows'))),
        waitToken,
      );
    } catch (error) {
      if (error instanceof SyntaxError) return '校对内容无法读取，请重新打开校对页。';
      return error instanceof CorrectionError ? error.message : publicError(error).message;
    }
    revalidatePath(path);
    redirect(path + '?version=' + id);
  }
  async function retryReport() {
    'use server';
    if (!baseId) notFound();
    await retryCorrectionReview(await requireOwner(), projectId, interviewId, baseId);
    revalidatePath(path);
  }
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-4">
      <PageHeader eyebrow={view.projectTitle} title="录音转写" />
      <Card className="grid gap-4">
        <h2 className="text-title font-semibold">原始录音</h2>
        <audio
          controls
          preload="metadata"
          aria-label="播放原始录音"
          className="w-full"
          src={'/api/media/' + view.assetId}
        />
        {noSpeech ? (
          <div className="grid justify-items-start gap-2">
            <p role="status" className="text-meta font-semibold">
              未识别到发言
            </p>
            <p className="text-meta text-muted-foreground">
              可以先试听原录音。请选一段能清楚听到人声的录音重新上传。
            </p>
            <Button asChild size="sm">
              <Link href={uploadRecordingPath(projectId)}>重新上传录音</Link>
            </Button>
          </div>
        ) : status === 'failed' ? (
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
            step={steps[job.step] ?? '处理录音'}
            waiting={<QueueNote jobId={job.id} />}
          />
        )}
        {(status === 'running' || status === 'queued') && <RefreshWhilePending />}
      </Card>
      {version && !noSpeech && (
        <>
          {version.history.length > 1 && (
            <nav aria-label="转写版本" className="flex flex-wrap items-center gap-2">
              <span className="text-meta text-muted-foreground mr-1">转写版本</span>
              {version.history.map((v) => (
                <Button key={v.id} asChild size="sm" variant={v.id === baseId ? 'soft' : 'ghost'}>
                  <Link
                    aria-current={v.id === baseId ? 'page' : undefined}
                    href={path + '?version=' + v.id}
                  >
                    {v.kind === 'raw' ? '原始' : '校对'} V{v.number}
                  </Link>
                </Button>
              ))}
            </nav>
          )}
          {editing ? (
            <TranscriptEditor
              key={version.revisionId}
              initialRows={version.rows}
              backHref={selectedPath}
              number={version.number}
              save={save}
            />
          ) : (
            <Card className="grid gap-4">
              <header className="flex flex-wrap items-center justify-between gap-3">
                <div className="grid gap-1">
                  <h2 className="text-title font-semibold">
                    {version.raw ? '原始转写' : '校对转写'}
                  </h2>
                  <p className="text-meta text-muted-foreground">
                    {version.rows.length} 段发言 ·{' '}
                    {version.raw ? '服务商原稿' : '已确认 · 第 ' + version.number + ' 版'}
                  </p>
                </div>
                {canEdit && (
                  <Button asChild size="sm" variant={version.raw ? 'primary' : 'secondary'}>
                    <Link href={selectedPath + '&edit=1'}>
                      <PencilLine aria-hidden />
                      {version.raw ? '开始校对' : '再次校对'}
                    </Link>
                  </Button>
                )}
              </header>
              {version.reportId ? (
                <div>
                  <Button asChild size="sm" variant="soft">
                    <Link href={reviewPath(projectId, version.reportId)}>查看本版复盘</Link>
                  </Button>
                </div>
              ) : version.jobStatus === 'failed' || version.jobStatus === 'cancelled' ? (
                <JobProgress
                  status="failed"
                  step="生成本版复盘"
                  errorCode={version.jobError}
                  reason="校对版本已保存，可重新生成复盘。"
                  action={
                    <form action={retryReport}>
                      <SubmitButton size="sm" variant="secondary" pendingLabel="正在恢复…">
                        重试复盘
                      </SubmitButton>
                    </form>
                  }
                />
              ) : version.jobStatus === 'queued' || version.jobStatus === 'running' ? (
                <>
                  <JobProgress status={version.jobStatus} step="生成本版复盘" />
                  <RefreshWhilePending />
                </>
              ) : null}
              {version.rows.length ? (
                <ol className="divide-border-subtle divide-y">
                  {version.rows.map((u, i) => (
                    <li key={i} className="grid gap-1.5 py-3">
                      <div className="text-caption text-muted-foreground flex flex-wrap items-center gap-3">
                        <span
                          className={
                            u.role === 'candidate' ? 'text-primary-soft-foreground' : undefined
                          }
                        >
                          {version.raw
                            ? u.speakerLabel === null
                              ? '说话人未区分'
                              : '说话人 ' + u.speakerLabel
                            : roleLabels[u.role]}
                        </span>
                        {!version.raw && <span>{partLabels[u.part]}</span>}
                        {u.startMs !== null && u.endMs !== null && (
                          <span className="tabular-nums">
                            {timeLabel(u.startMs)}–{timeLabel(u.endMs)}
                            {u.timingPrecision === 'chunk' ? ' · 分块范围' : ''}
                          </span>
                        )}
                      </div>
                      <p
                        className={
                          'text-body leading-relaxed wrap-anywhere whitespace-pre-wrap ' +
                          (u.role === 'interviewer' ? 'text-muted-foreground' : 'text-foreground')
                        }
                      >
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
        </>
      )}
    </div>
  );
}
