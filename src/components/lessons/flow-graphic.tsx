import type { FlowDiagram } from '@/lib/flow-diagram';
import { layoutFlow, pickFlowDirection } from '@/lib/diagram-layout';
import { cn } from '@/lib/utils';
import { diagramKey, focusBox, roleBox, roleIcons } from './diagram-style';
import { LessonDiagramFigure } from './lesson-diagram-figure';

type FlowShape = Pick<FlowDiagram, 'nodes' | 'edges'>;

/**
 * Draws a flow diagram from data. `visible` limits which nodes are shown (narration may reveal
 * them one by one) and `focus` marks the node being explained; without them the whole diagram shows.
 */
export function FlowGraphic({
  diagram,
  direction,
  label,
  visible,
  focus,
  nodeWidth,
  className,
}: {
  diagram: FlowShape;
  direction: 'right' | 'down';
  label: string;
  visible?: ReadonlySet<string>;
  focus?: string;
  nodeWidth?: number;
  className?: string;
}) {
  const layout = layoutFlow(diagram, direction, { nodeWidth });
  const key = diagramKey([diagram, direction, nodeWidth]);
  const shown = (id: string) => !visible || visible.has(id);
  const relations = diagram.edges
    .map((e) => {
      const from = diagram.nodes.find((n) => n.id === e.from)?.label;
      const to = diagram.nodes.find((n) => n.id === e.to)?.label;
      return `${from} 到 ${to}${e.label ? `（${e.label}）` : ''}`;
    })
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
      {layout.edges.map((edge) => {
        if (!shown(edge.from) || !shown(edge.to)) return null;
        const active = focus !== undefined && (edge.from === focus || edge.to === focus);
        return (
          <g key={edge.from + '>' + edge.to} data-edge={edge.from + '>' + edge.to}>
            <path
              d={edge.path}
              fill="none"
              strokeWidth={active ? 2 : 1.5}
              strokeDasharray={edge.dashed ? '5 4' : undefined}
              className={active ? 'stroke-primary' : 'stroke-muted-foreground'}
              markerEnd={`url(#${key}-${active ? 'focus' : 'rest'})`}
            />
            {edge.label && (
              <g>
                <rect
                  x={edge.label.x - edge.label.w / 2}
                  y={edge.label.y - 10}
                  width={edge.label.w}
                  height={20}
                  rx={10}
                  className="fill-background stroke-border"
                />
                <text
                  x={edge.label.x}
                  y={edge.label.y}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className="fill-muted-foreground text-caption"
                >
                  {edge.label.text}
                </text>
              </g>
            )}
          </g>
        );
      })}
      {layout.nodes.map((node) => {
        if (!shown(node.id)) return null;
        const Icon = roleIcons[node.role];
        const active = focus === node.id;
        const block = node.lines.length * 18 + node.detail.length * 16;
        const top = node.y + (node.h - block) / 2;
        const textX = Icon ? node.x + 14 + 16 + 7 : node.x + node.w / 2;
        const anchor = Icon ? 'start' : 'middle';
        return (
          <g key={node.id} data-node={node.id} aria-current={active ? 'true' : undefined}>
            <rect
              x={node.x}
              y={node.y}
              width={node.w}
              height={node.h}
              rx={12}
              strokeWidth={active ? 2 : 1.25}
              className={active ? focusBox : roleBox[node.role]}
            />
            {Icon && (
              <Icon
                x={node.x + 14}
                y={node.y + node.h / 2 - 8}
                size={16}
                aria-hidden
                className={active ? 'text-primary' : 'text-muted-foreground'}
              />
            )}
            <text textAnchor={anchor} className="fill-foreground text-meta font-medium">
              {node.lines.map((line, i) => (
                <tspan key={i} x={textX} y={top + 13 + i * 18}>
                  {line}
                </tspan>
              ))}
            </text>
            {node.detail.length > 0 && (
              <text textAnchor={anchor} className="fill-muted-foreground text-caption">
                {node.detail.map((line, i) => (
                  <tspan key={i} x={textX} y={top + node.lines.length * 18 + 12 + i * 16}>
                    {line}
                  </tspan>
                ))}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

const phoneNodeWidth = 132;

/**
 * A flow diagram sized for where it is read: the preferred direction while it fits the column,
 * and on phones a narrower drawing instead of shrinking the text.
 */
export function FlowFigure({
  diagram,
  available = 720,
  visible,
  focus,
}: {
  diagram: FlowDiagram;
  available?: number;
  visible?: ReadonlySet<string>;
  focus?: string;
}) {
  const wide = pickFlowDirection(diagram, diagram.direction, available);
  const narrow = pickFlowDirection(diagram, 'down', 340, { nodeWidth: phoneNodeWidth });
  // Variants switch on the space the figure gets (a container query), not on the viewport.
  return (
    <div className="@container min-w-0">
      <LessonDiagramFigure width={layoutFlow(diagram, wide).width} caption={diagram.caption}>
        <FlowGraphic
          diagram={diagram}
          direction={wide}
          label={diagram.caption}
          visible={visible}
          focus={focus}
          className="hidden py-3 @2xl:block"
        />
        <FlowGraphic
          diagram={diagram}
          direction={narrow}
          nodeWidth={phoneNodeWidth}
          label={diagram.caption}
          visible={visible}
          focus={focus}
          className="py-3 @2xl:hidden"
        />
      </LessonDiagramFigure>
    </div>
  );
}
