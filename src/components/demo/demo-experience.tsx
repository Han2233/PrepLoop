'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { PageHeader } from '../common/page-header';
import { StageAvatar } from '../common/stage-avatar';
import { InterviewStage } from '../interviews/interview-stage';
import { EvidenceHighlight } from '../review/evidence-highlight';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import {
  demoAnswers,
  demoOrders,
  demoQuestion,
  demoReference,
  type DemoAnswer,
  type DemoOrder,
} from './cache-scenario';

const stages = ['看一节短课', '答一道面试题', '看一份复盘'] as const;

export function DemoExperience({ startAtQuestion = false }: { startAtQuestion?: boolean }) {
  const [stage, setStage] = useState(startAtQuestion ? 1 : 0);
  const [selectedOrder, setSelectedOrder] = useState<DemoOrder>(demoOrders[0].id);
  const [answer, setAnswer] = useState<DemoAnswer | null>(null);
  const [reason, setReason] = useState('');
  const stageRef = useRef<HTMLDivElement>(null);
  const previousStage = useRef(stage);
  const order = demoOrders.find(({ id }) => id === selectedOrder) ?? demoOrders[0];

  useEffect(() => {
    if (stage === previousStage.current) return;
    previousStage.current = stage;
    stageRef.current?.focus();
  }, [stage]);

  return (
    <div className="mx-auto grid w-full max-w-3xl gap-5">
      <PageHeader title="试用示例" description="这里使用预设内容，作答只留在当前页面。" />
      <ol
        aria-label="试用步骤"
        className="text-meta text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-2"
      >
        {stages.map((label, index) => (
          <li key={label} className="flex items-center gap-3">
            {index > 0 && <ArrowRight aria-hidden className="size-3.5" />}
            {index === stage ? (
              <strong aria-current="step" className="text-foreground">
                {label}
              </strong>
            ) : (
              label
            )}
          </li>
        ))}
      </ol>
      <div ref={stageRef} tabIndex={-1} aria-label={stages[stage]} className="grid min-w-0 gap-4">
        {stage === 0 && (
          <>
            <section className="bg-stage-gradient text-stage-foreground rounded-card shadow-card grid gap-3 p-4 sm:p-5">
              <div className="flex items-center gap-3">
                <StageAvatar label="师" speaking={false} />
                <h2 className="text-title font-semibold">清了缓存，为什么还能读到旧价格？</h2>
              </div>
              <p className="text-body leading-relaxed">
                缓存没命中时，服务会查数据库，再把查到的价格放回缓存。下面交换“读”和“提交”的先后，看看之后的请求会读到哪个价格。
              </p>
            </section>
            <Card className="grid gap-4">
              <fieldset className="grid gap-3">
                <legend className="text-title mb-3 font-semibold">交换事件顺序</legend>
                <div className="flex flex-wrap gap-2">
                  {demoOrders.map((candidate) => (
                    <Button
                      key={candidate.id}
                      type="button"
                      variant={selectedOrder === candidate.id ? 'soft' : 'secondary'}
                      aria-pressed={selectedOrder === candidate.id}
                      onClick={() => setSelectedOrder(candidate.id)}
                    >
                      {candidate.label}
                    </Button>
                  ))}
                </div>
              </fieldset>
              <ol className="text-body list-decimal space-y-1 ps-5 leading-relaxed">
                {order.events.map((event) => (
                  <li key={event}>{event}</li>
                ))}
              </ol>
              <div role="status" className="bg-muted rounded-item grid gap-1 p-3">
                <p className="text-meta font-semibold">
                  下一次命中缓存时显示 {order.cachedPrice} 元
                </p>
                <p className="text-meta text-muted-foreground">{order.reason}</p>
              </div>
            </Card>
            <Button type="button" className="justify-self-start" onClick={() => setStage(1)}>
              去模拟面试 <ArrowRight aria-hidden />
            </Button>
          </>
        )}
        {stage === 1 && (
          <>
            <InterviewStage earlier={[]} question={demoQuestion} phase="none" status="等你作答" />
            <Card>
              <form
                className="grid gap-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (answer) setStage(2);
                }}
              >
                <fieldset className="grid gap-2">
                  <legend className="text-title mb-3 font-semibold">哪一个更接近你的判断？</legend>
                  {demoAnswers.map((candidate) => (
                    <label
                      key={candidate.id}
                      className="border-border hover:bg-muted rounded-item text-body flex cursor-pointer items-start gap-2.5 border p-3"
                    >
                      <input
                        type="radio"
                        name="demo-answer"
                        required
                        checked={answer?.id === candidate.id}
                        onChange={() => setAnswer(candidate)}
                        className="accent-primary mt-1 shrink-0"
                      />
                      {candidate.answer}
                    </label>
                  ))}
                </fieldset>
                <label className="text-meta grid gap-2">
                  补一句你的理由（选填）
                  <textarea
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    maxLength={1200}
                    rows={3}
                    className="bg-background border-border rounded-item text-body w-full resize-y border p-3"
                  />
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" disabled={!answer}>
                    提交并查看复盘 <ArrowRight aria-hidden />
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setStage(0)}>
                    先看短课
                  </Button>
                </div>
              </form>
            </Card>
          </>
        )}
        {stage === 2 && answer && (
          <>
            <Card variant="raised" className="grid gap-3">
              <h2 className="text-title font-semibold">本题复盘</h2>
              <p className="text-meta text-muted-foreground">以下是与你选项对应的预写反馈。</p>
              <blockquote className="text-body leading-relaxed">
                <EvidenceHighlight>{answer.answer}</EvidenceHighlight>
              </blockquote>
              <p className="text-body leading-relaxed">{answer.feedback}</p>
              {reason.trim() && (
                <details className="text-meta">
                  <summary className="cursor-pointer">查看你补充的理由</summary>
                  <p className="mt-2 wrap-anywhere whitespace-pre-wrap">{reason}</p>
                </details>
              )}
            </Card>
            <Card className="grid gap-2">
              <h2 className="text-title font-semibold">一种可以讲清楚的答法</h2>
              <p className="text-body leading-relaxed">{demoReference}</p>
              <p className="text-meta text-muted-foreground">
                再练一次时，试着说清数据库什么时候提交、缓存又是何时写回的。
              </p>
            </Card>
            <div className="flex flex-wrap gap-2">
              <Button asChild>
                <Link href="/">
                  准备我的面试 <ArrowRight aria-hidden />
                </Link>
              </Button>
              <Button type="button" variant="secondary" onClick={() => setStage(1)}>
                重新回答
              </Button>
              <Button type="button" variant="ghost" onClick={() => setStage(0)}>
                回到短课
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
