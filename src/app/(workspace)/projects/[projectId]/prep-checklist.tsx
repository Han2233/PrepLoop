import { StartLesson } from '@/components/lessons/start-lesson';
import { BookOpen, ChevronRight, ListChecks } from 'lucide-react';
import Link from 'next/link';
import { RefreshWhilePending } from '@/components/common/refresh-while-pending';
import { JobProgress } from '@/components/common/job-progress';
import { QueueNote } from '@/app/(workspace)/queue-note';
import { ChecklistEvidence } from '@/components/projects/checklist-evidence';
import { EvidenceDisclosure } from '@/components/projects/evidence-disclosure';
import { AnswerQuote } from '@/components/skills/answer-quote';
import { PreparationButton } from '@/components/projects/preparation-controls';
import { SkillStatusBadge } from '@/components/skills/skill-status-badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { prepPriorityLabels } from '@/lib/prep-checklist';
import type { preparationView } from '@/server/services/prep-checklists';
import { generatePreparation } from '../actions';

type View = Awaited<ReturnType<typeof preparationView>>;
const linkStyle =
  'text-primary inline-flex min-h-6 items-center gap-1 underline-offset-4 hover:underline';
const failureReasons: Record<string, string> = {
  prep_invalid_output: '生成内容未通过技能或引文校验，可以重新生成。',
  prep_truncated: '模型生成的内容被截断，未能保存完整清单。请重试。',
  prep_version_changed: '岗位或规划配置已更新，请刷新后按当前资料生成。',
  prep_provider_error: '模型服务暂时不可用，请稍后重试。',
};

function ChecklistItems({
  checklist,
  projectId,
}: {
  checklist: NonNullable<View['checklist']>;
  projectId: string;
}) {
  if (!checklist.items.length)
    return (
      <p className="text-body text-muted-foreground">
        这两份资料中没有找到能对应本岗位技能的具体依据。可以补充工作职责或项目经历，再生成清单。
      </p>
    );
  return (
    <ol className="divide-border-subtle grid divide-y">
      {checklist.items.map((item) => (
        <li
          key={item.skillId}
          id={'skill-' + item.skillId}
          className="grid min-w-0 scroll-mt-4 gap-2 py-4 first:pt-0 last:pb-0"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h3 className="text-title font-semibold">
              <Link
                className="text-primary-soft-foreground inline-flex min-h-6 items-center gap-1 underline-offset-4 hover:underline"
                href={
                  '/projects/' +
                  projectId +
                  '/skills/' +
                  encodeURIComponent(item.skillId) +
                  '?checklist=' +
                  checklist.id
                }
              >
                {item.skillTitle}
                <span className="sr-only">，进入技能学习</span>
                <ChevronRight aria-hidden className="size-4 shrink-0" />
              </Link>
            </h3>
            <span className="text-caption text-primary font-medium">
              {prepPriorityLabels[item.priority]}
            </span>
            <SkillStatusBadge status={item.progress.status} />
          </div>
          <p className="text-body wrap-anywhere">{item.reason}</p>
          {item.progress.status === 'demonstrated' && (
            <AnswerQuote quote={item.progress.answer.quote} />
          )}
          <StartLesson projectId={projectId} source={{ kind: 'skill', skillId: item.skillId }} />
          <EvidenceDisclosure count={item.evidence.length} skillTitle={item.skillTitle}>
            <ChecklistEvidence
              projectId={projectId}
              versions={checklist}
              evidence={item.evidence}
            />
          </EvidenceDisclosure>
          {item.reference && (
            <a
              href={item.reference.sourceUrl}
              className={linkStyle + ' text-caption w-fit'}
              target="_blank"
              rel="noreferrer"
            >
              <BookOpen aria-hidden className="size-3.5 shrink-0" /> 延伸阅读 ·{' '}
              {item.reference.title}
            </a>
          )}
        </li>
      ))}
    </ol>
  );
}

export function PrepChecklistPanel({
  view,
  projectId,
  resumeId,
  jdId,
  roleVersion,
  personalized = false,
}: {
  view: View;
  projectId: string;
  resumeId: string | null;
  jdId: string | null;
  roleVersion?: string;
  personalized?: boolean;
}) {
  const { checklist, job, isCurrent } = view;
  const active = job?.status === 'queued' || job?.status === 'running' ? job.status : null;
  const retry = job?.status === 'failed' || job?.status === 'cancelled';
  const canGenerate = !!resumeId && !!jdId && !!roleVersion && !isCurrent;
  const control = canGenerate && !active && (
    <PreparationButton
      label={retry ? '重试生成' : checklist ? '按当前资料生成' : '生成准备清单'}
      action={generatePreparation.bind(null, {
        projectId,
        resumeId,
        jdId,
        roleConfigVersion: roleVersion,
        retryId: retry ? job.id : undefined,
      })}
    />
  );
  return (
    <Card
      id={personalized ? 'document-preparation' : 'preparation'}
      aria-labelledby="preparation-heading"
      className="grid min-w-0 scroll-mt-20 gap-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <h2 id="preparation-heading" className="text-title flex items-center gap-2 font-semibold">
            <ListChecks aria-hidden className="text-primary size-5" />
            {personalized ? '根据资料补充的准备建议' : '面试准备清单'}
          </h2>
          {checklist && (
            <p className="text-caption text-muted-foreground">
              简历 V{checklist.resumeVersion} · 岗位描述 V{checklist.jdVersion} ·{' '}
              {checklist.provider === 'fake' ? '离线模拟' : 'DeepSeek'} · {checklist.items.length}{' '}
              项
              {roleVersion &&
                roleVersion !== checklist.roleConfigVersion &&
                ' · 生成时岗位配置 ' + checklist.roleConfigVersion}
            </p>
          )}
        </div>
        {!retry && control}
      </div>
      {!checklist && (!resumeId || !jdId) && (
        <p className="text-body text-muted-foreground">
          请先{!resumeId && !jdId ? '添加简历和岗位描述' : !resumeId ? '添加简历' : '添加岗位描述'}
          ，生成后可以逐项查看准备理由和资料原文。
        </p>
      )}
      {!roleVersion && (
        <p className="text-meta text-muted-foreground">这个岗位的配置暂时不可用。</p>
      )}
      {(!resumeId || !jdId) && (
        <Button asChild size="sm" variant="soft" className="w-fit">
          <Link
            href={
              '/projects/' + projectId + '/documents/' + (!resumeId ? 'resume' : 'job_description')
            }
          >
            {!resumeId ? '去添加简历' : '去添加岗位描述'}
          </Link>
        </Button>
      )}
      {checklist && !isCurrent && (
        <p className="text-meta bg-muted rounded-lg px-3 py-2">
          当前资料或规划配置已更新。以下清单仍引用生成时的版本。
        </p>
      )}
      {canGenerate && !active && (
        <p className="text-meta text-muted-foreground">
          清单会结合简历和岗位要求安排练习。在线生成时，两份资料的正文会发送给 DeepSeek。
        </p>
      )}
      {active && (
        <>
          <JobProgress
            status={active}
            step={active === 'queued' ? '等待生成准备清单' : '正在提取技能并核对引文'}
            waiting={<QueueNote jobId={job?.id} />}
          />
          <RefreshWhilePending />
        </>
      )}
      {job?.status === 'failed' && (
        <JobProgress
          status="failed"
          step="准备清单生成失败"
          reason={failureReasons[job.lastError ?? ''] ?? '这次生成未完成，请稍后重试。'}
          errorCode={job.lastError}
          action={control}
        />
      )}
      {job?.status === 'cancelled' && (
        <JobProgress status="cancelled" step="准备清单生成已取消" action={control} />
      )}
      {checklist && <ChecklistItems checklist={checklist} projectId={projectId} />}
    </Card>
  );
}
