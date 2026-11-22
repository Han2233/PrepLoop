import type { LessonDiagram } from '@/lib/lesson';

type Comparison = Extract<LessonDiagram, { kind: 'layout_comparison' }>;

const emphasisClass = {
  size: 'text-heading font-semibold leading-tight',
  contrast: 'bg-foreground text-background rounded-item px-3 py-2 font-semibold',
  space: 'border-border-subtle border-b pb-6 pt-4',
} as const;

export function LessonLayoutComparison({ diagram }: { diagram: Comparison }) {
  const copy = new Map(diagram.items.map((item) => [item.id, item.text]));
  return (
    <div className="bg-muted/40 @container p-3">
      <div className="grid gap-4 @lg:grid-cols-2">
        {diagram.variants.map((variant, i) => {
          const block = (id: string) => (
            <p
              key={id}
              className={
                variant.emphasis === id
                  ? 'min-w-0 wrap-anywhere ' + emphasisClass[variant.emphasisStyle]
                  : 'text-body min-w-0 leading-relaxed wrap-anywhere'
              }
            >
              {copy.get(id)}
            </p>
          );
          return (
            <section
              key={i}
              aria-label={variant.title}
              className="grid min-w-0 content-start gap-2"
            >
              <h3 className="text-meta text-muted-foreground font-medium">{variant.title}</h3>
              <div className="border-border bg-card rounded-item min-w-0 border p-4">
                {variant.layout === 'sidebar' ? (
                  <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] items-start gap-4">
                    {block(variant.order[0]!)}
                    <div className="border-border-subtle grid min-w-0 gap-3 border-s ps-3">
                      {variant.order.slice(1).map(block)}
                    </div>
                  </div>
                ) : (
                  <div className="grid gap-3">{variant.order.map(block)}</div>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
