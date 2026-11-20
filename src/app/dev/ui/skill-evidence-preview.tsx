import { EvidenceHighlight } from '@/components/review/evidence-highlight';
import { AnswerQuote } from '@/components/skills/answer-quote';
import { SkillStatusBadge } from '@/components/skills/skill-status-badge';
import { buildDemonstratedObservation, deriveSkillProgress } from '@/server/domain/skill-status';

const utterance = {
  id: '15da6aa4-88b7-4657-8d9e-078ee24dd87e',
  revisionId: '1e1f9c23-b6bc-4b15-9f9b-b2d6af893f22',
  speakerRole: 'candidate',
  text: '预约要同时写两个地方。我把预约记录和名额更新放在同一个事务里，扣减名额失败就回滚，两条写入都不保留。',
};
const quote = '我把预约记录和名额更新放在同一个事务里，扣减名额失败就回滚，两条写入都不保留。';

export function SkillEvidencePreview() {
  const charStart = utterance.text.indexOf(quote);
  const observation = buildDemonstratedObservation(utterance, {
    skillId: 'backend.database.transactions',
    verdict: 'keep',
    summary: '回答说明了事务边界和失败后的处理。',
    evidence: {
      revisionId: utterance.revisionId,
      utteranceId: utterance.id,
      charStart,
      charEnd: charStart + quote.length,
      quote,
    },
  });
  const progress = deriveSkillProgress(
    observation ? [{ ...observation, createdAt: new Date('2026-11-20T00:00:00Z') }] : [],
  );
  return (
    <div className="grid min-w-0 gap-3 p-4 sm:p-5">
      <p className="text-caption text-muted-foreground">虚构示例 · 首次回答</p>
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-title font-semibold">多步写入与回滚</h4>
        <SkillStatusBadge status={progress.status} />
      </div>
      <p className="text-body">预约记录已经写入，扣减名额却失败了。你会怎样保证数据一致？</p>
      {progress.status === 'demonstrated' && (
        <>
          <AnswerQuote quote={progress.answer.quote} />
          <details className="text-meta text-muted-foreground">
            <summary className="min-h-6 w-fit cursor-pointer">查看完整示例回答</summary>
            <p className="text-body text-foreground mt-2">
              {utterance.text.slice(0, progress.answer.charStart)}
              <EvidenceHighlight active>{progress.answer.quote}</EvidenceHighlight>
              {utterance.text.slice(progress.answer.charEnd)}
            </p>
          </details>
        </>
      )}
    </div>
  );
}
