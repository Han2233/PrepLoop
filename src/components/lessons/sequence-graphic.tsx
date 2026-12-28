'use client';

import { useState } from 'react';
import type { SequenceDiagram } from '@/lib/flow-diagram';
import { diagramType, layoutSequence, measureText } from '@/lib/diagram-layout';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { diagramKey, focusBox, roleBox, roleIcons } from './diagram-style';
import { LessonDiagramFigure } from './lesson-diagram-figure';

type SequenceShape = Pick<SequenceDiagram, 'participants' | 'messages'>;

/**
 * Draws who sends what to whom, in order. Messages carry their number so narration can refer to
 * them; `visible` shows only the first messages, `focus` marks the one being explained, and
 * `activeIds` highlights a chosen branch path.
 */
export function SequenceGraphic({
  diagram,
  label,
  visible,
  focus,
  activeIds,
  compact = false,
  className,
}: {
  diagram: SequenceShape;
  label: string;
  visible?: number;
  focus?: number;
  activeIds?: ReadonlySet<string>;
  compact?: boolean;
  className?: string;
}) {
  const layout = layoutSequence(diagram, { compact });
  const key = diagramKey([diagram, compact]);
  const name = new Map(diagram.participants.map((p) => [p.id, p.label]));
  const relations = diagram.messages
    .map((m, i) => `${i + 1}. ${name.get(m.from)} 到 ${name.get(m.to)}：${m.text}`)
    .join('；');
  return (
    <svg
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      width={layout.width}
      className={cn('mx-auto block h-auto max-w-full', className)}
      role="img"
      aria-labelledby={key + '-t ' + key + '-d'}
    >
      <title id={key + '-t'}>{label}</title>
      <desc id={key + '-d'}>{relations}</desc>
      <defs>
        {(['rest', 'focus'] as const).map((tone) => (
          <marker
            key={tone}
            id={`${key}-${tone}`}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path
              d="M 0 0 L 10 5 L 0 10 z"
              className={tone === 'focus' ? 'fill-primary' : 'fill-muted-foreground'}
            />
          </marker>
        ))}
      </defs>
      {layout.participants.map((p) => (
        <line
          key={'life-' + p.id}
          x1={p.center}
          x2={p.center}
          y1={layout.lifelineTop}
          y2={layout.lifelineBottom}
          strokeDasharray="4 5"
          className="stroke-border-strong"
        />
      ))}
      {layout.participants.map((p) => {
        const Icon = compact ? undefined : roleIcons[p.role];
        const textWidth = Math.max(...p.lines.map((l) => measureText(l, diagramType.label)));
        const start = p.center - (textWidth + (Icon ? 23 : 0)) / 2;
        const top = p.y + (p.h - p.lines.length * 18) / 2;
        const branchHit = activeIds !== undefined && activeIds.has(p.id);
        const dimmed =
          activeIds !== undefined &&
          !branchHit &&
          !diagram.messages.some(
            (m, i) => activeIds.has(String(i + 1)) && (m.from === p.id || m.to === p.id),
          );
        return (
          <g key={p.id} data-participant={p.id} opacity={dimmed ? 0.35 : undefined}>
            <rect
              x={p.x}
              y={p.y}
              width={p.w}
              height={p.h}
              rx={12}
              strokeWidth={branchHit ? 2 : 1.25}
              className={branchHit ? focusBox : roleBox[p.role]}
            />
            {Icon && (
              <Icon
                x={start}
                y={p.y + p.h / 2 - 8}
                size={16}
                aria-hidden
                className={branchHit ? 'text-primary' : 'text-muted-foreground'}
              />
            )}
            <text
              textAnchor={Icon ? 'start' : 'middle'}
              className="fill-foreground text-meta font-medium"
            >
              {p.lines.map((line, i) => (
                <tspan key={i} x={Icon ? start + 23 : p.center} y={top + 13 + i * 18}>
                  {line}
                </tspan>
              ))}
            </text>
          </g>
        );
      })}
      {layout.messages.map((m) => {
        if (visible !== undefined && m.index >= visible) return null;
        const raw = diagram.messages[m.index]!;
        const branchHit =
          activeIds !== undefined &&
          (activeIds.has(String(m.index + 1)) ||
            (activeIds.has(raw.from) && activeIds.has(raw.to)));
        const dimmed = activeIds !== undefined && !branchHit;
        const active = focus === m.index || branchHit;
        const forward = m.x2 >= m.x1;
        const path = m.self
          ? `M ${m.x1} ${m.y - 14} H ${m.x1 + 30} V ${m.y} H ${m.x1 + 2}`
          : `M ${m.x1} ${m.y} H ${m.x2 + (forward ? -1 : 1)}`;
        const widest = Math.max(...m.lines.map((l) => measureText(l, diagramType.message)));
        const badgeX = m.self ? m.labelX + 9 : m.labelX - widest / 2 - 14;
        const textX = m.self ? m.labelX + 24 : m.labelX;
        return (
          <g
            key={m.index}
            data-message={m.index}
            aria-current={active ? 'true' : undefined}
            opacity={dimmed ? 0.28 : undefined}
          >
            <path
              d={path}
              fill="none"
              strokeWidth={active ? 2 : 1.5}
              strokeDasharray={m.reply ? '5 4' : undefined}
              className={active ? 'stroke-primary' : 'stroke-muted-foreground'}
              markerEnd={`url(#${key}-${active ? 'focus' : 'rest'})`}
            />
            <circle
              cx={badgeX}
              cy={m.labelTop + 8}
              r={8.5}
              className={active ? 'fill-primary' : 'fill-muted'}
            />
            <text
              x={badgeX}
              y={m.labelTop + 8}
              textAnchor="middle"
              dominantBaseline="central"
              className={cn(
                'text-caption font-semibold',
                active ? 'fill-primary-foreground' : 'fill-muted-foreground',
              )}
            >
              {m.index + 1}
            </text>
            <text
              textAnchor={m.self ? 'start' : 'middle'}
              className={cn(
                'text-caption',
                active ? 'fill-foreground font-medium' : 'fill-foreground',
              )}
            >
              {m.lines.map((line, i) => (
                <tspan key={i} x={textX} y={m.labelTop + 12 + i * 16}>
                  {line}
                </tspan>
              ))}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** A sequence diagram with a compact drawing on phones instead of shrunken text. */
export function SequenceFigure({
  diagram,
  visible,
  focus,
}: {
  diagram: SequenceDiagram;
  visible?: number;
  focus?: number;
}) {
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(null);
  const branches = diagram.branches;
  const activeBranch = branches?.find((b) => b.id === selectedBranchId);
  const activeIds = activeBranch ? new Set(activeBranch.activeIds) : undefined;
  return (
    <div className="@container min-w-0">
      <LessonDiagramFigure width={layoutSequence(diagram).width} caption={diagram.caption}>
        {branches && branches.length > 0 && (
          <div className="border-border-subtle bg-muted/50 grid gap-2 border-b px-3 py-2.5">
            <div
              role="group"
              aria-label="切换分支路径"
              className="flex flex-wrap items-center gap-1.5"
            >
              <Button
                type="button"
                size="sm"
                variant={selectedBranchId === null ? 'primary' : 'secondary'}
                aria-pressed={selectedBranchId === null}
                onClick={() => setSelectedBranchId(null)}
              >
                全部路径
              </Button>
              {branches.map((branch) => {
                const selected = selectedBranchId === branch.id;
                return (
                  <Button
                    key={branch.id}
                    type="button"
                    size="sm"
                    variant={selected ? 'primary' : 'secondary'}
                    aria-pressed={selected}
                    onClick={() => setSelectedBranchId(selected ? null : branch.id)}
                  >
                    {branch.label}
                  </Button>
                );
              })}
            </div>
            {activeBranch?.note && (
              <p aria-live="polite" className="text-caption text-muted-foreground">
                {activeBranch.note}
              </p>
            )}
          </div>
        )}
        <SequenceGraphic
          diagram={diagram}
          label={diagram.caption}
          visible={visible}
          focus={focus}
          activeIds={activeIds}
          className="hidden py-3 @2xl:block"
        />
        <SequenceGraphic
          diagram={diagram}
          label={diagram.caption}
          visible={visible}
          focus={focus}
          activeIds={activeIds}
          compact
          className="py-3 @2xl:hidden"
        />
      </LessonDiagramFigure>
    </div>
  );
}
