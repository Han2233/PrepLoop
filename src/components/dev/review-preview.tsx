'use client';

import { ChevronDown, LocateFixed, Quote } from 'lucide-react';
import { useId, useState } from 'react';
import {
  issueTypeSchema,
  skillStatusSchema,
  verificationVerdictSchema,
  type VerificationVerdict,
} from '@/lib/review-status';
import { EvidenceHighlight } from '../review/evidence-highlight';
import { IssueTypeBadge } from '../review/issue-type-badge';
import { VerdictLabel } from '../review/verdict-label';
import { SkillStatusBadge } from '../skills/skill-status-badge';
import { Button } from '../ui/button';

const descriptions = {
  keep: '回答提到了响应时间，可以补充比较的是平均值还是分位数。',
  revise: '回答说明了排查顺序，可以再说明响应时间的统计方式。',
  insufficient_evidence: '这段原话不足以判断响应时间的统计方式。',
  withdraw: '这条草稿已撤回。',
};

export function ReviewPreview() {
  const [verdict, setVerdict] = useState<VerificationVerdict>('keep');
  const [active, setActive] = useState(false);
  const quoteId = useId();
  const selectId = useId();
  return (
    <div className="grid gap-4 p-4 sm:p-5">
      <div className="rounded-item border-border bg-card border">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4">
          <span className="text-meta inline-flex items-center gap-2 font-semibold">
            <Quote aria-hidden className="text-primary-soft-foreground size-4" />
            候选人原话
          </span>
          <span className="text-caption text-subtle-foreground">转写 v1 · 规则 v1</span>
        </div>
        <blockquote id={quoteId} className="text-body px-4 pt-3 pb-4 leading-loose">
          我先查了请求日志，再
          <EvidenceHighlight active={active} verdict={verdict}>
            对比修改前后的响应时间
          </EvidenceHighlight>
          。
        </blockquote>
        <div className="border-border-subtle grid gap-2 border-t px-4 py-3">
          {verdict === 'withdraw' ? (
            <details>
              <summary className="text-meta text-muted-foreground min-h-6 cursor-pointer">
                查看已撤回的草稿（1）
              </summary>
              <div className="mt-2">
                <VerdictLabel verdict="withdraw" showWithdrawn />
              </div>
            </details>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <IssueTypeBadge type="missing_project_detail" verdict={verdict} />
                <VerdictLabel verdict={verdict} />
              </div>
              <p className="text-meta">{descriptions[verdict]}</p>
            </>
          )}
        </div>
        <div className="border-border-subtle flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5">
          <div className="relative inline-flex min-w-0 items-center">
            <label className="sr-only" htmlFor={selectId}>
              示例核验结果
            </label>
            <select
              id={selectId}
              value={verdict}
              onChange={(event) => setVerdict(verificationVerdictSchema.parse(event.target.value))}
              className="border-border bg-card text-caption min-h-[30px] max-w-full cursor-pointer appearance-none rounded-lg border py-1 pr-7 pl-2"
            >
              <option value="keep">核验保留</option>
              <option value="revise">核验修正</option>
              <option value="insufficient_evidence">信息不足</option>
              <option value="withdraw">撤回草稿</option>
            </select>
            <ChevronDown
              aria-hidden
              className="text-muted-foreground pointer-events-none absolute right-2 size-3.5"
            />
          </div>
          <Button
            variant="soft"
            size="sm"
            aria-controls={quoteId}
            aria-pressed={active}
            onClick={() => {
              setActive(!active);
              if (!active) document.getElementById(quoteId)?.scrollIntoView({ block: 'nearest' });
            }}
          >
            <LocateFixed aria-hidden />
            {active ? '取消定位' : '定位原话'}
          </Button>
        </div>
      </div>
      <div className="grid gap-2">
        <h4 className="text-meta font-semibold">技能状态</h4>
        <div className="flex flex-wrap gap-1.5">
          {skillStatusSchema.options.map((status) => (
            <SkillStatusBadge key={status} status={status} />
          ))}
        </div>
      </div>
      <div className="grid gap-2">
        <h4 className="text-meta font-semibold">问题类型</h4>
        <div className="flex flex-wrap gap-1.5">
          {issueTypeSchema.options.map((type) => (
            <IssueTypeBadge key={type} type={type} />
          ))}
        </div>
      </div>
    </div>
  );
}
