import { Card } from '../ui/card';

export function ReviewPreview({
  preview,
}: {
  preview: {
    checked: number;
    total: number;
    items: {
      id: string;
      question: string;
      claim: string;
      quote?: string;
      suggestion: string | null;
      clarification: string | null;
    }[];
  } | null;
}) {
  if (!preview?.total) return null;
  return (
    <Card className="grid gap-3" aria-label="复盘进度">
      <h2 className="text-title font-semibold">已核对的问答</h2>
      <div className="grid grid-cols-[1fr_auto] items-center gap-3">
        <progress
          className="accent-primary w-full"
          aria-label="复盘已处理的问答"
          value={preview.checked}
          max={preview.total}
        />
        <span className="text-meta tabular-nums">
          {preview.checked} / {preview.total}
        </span>
      </div>
      {preview.items.map(({ id, question, claim, quote, clarification, suggestion }, index) => (
        <details
          key={id}
          open={index === 0}
          className="border-border-subtle grid gap-2 border-t pt-3"
        >
          <summary className="text-body cursor-pointer font-medium">{question}</summary>
          <p className="text-body pt-2">{claim}</p>
          {quote && (
            <blockquote className="border-border-subtle text-meta text-muted-foreground my-2 border-s-2 ps-3 wrap-anywhere">
              {quote}
            </blockquote>
          )}
          {suggestion && (
            <p className="text-body text-primary pt-2 wrap-anywhere">
              {clarification ? '还需确认' : '下次可以这样答'} · {suggestion}
            </p>
          )}
        </details>
      ))}
    </Card>
  );
}
