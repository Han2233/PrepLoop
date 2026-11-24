import type { DiagramRole, FlowDiagram, SequenceDiagram } from './flow-diagram';

// Layout runs wherever the diagram renders (server or browser), so text is measured by an
// approximation of the system font instead of a canvas: CJK glyphs are one em wide.
const cjk = '⺀-鿿豈-﫿︰-﹏＀-￯　-〿';
const cjkChar = new RegExp(`[${cjk}]`, 'u');
const tokenPattern = new RegExp(`[${cjk}]|[^\\s${cjk}]+\\s*|\\s+`, 'gu');

export function measureText(text: string, size: number) {
  let width = 0;
  for (const ch of text) {
    if (cjkChar.test(ch)) width += size;
    else if (ch === ' ') width += size * 0.3;
    else if (/[il.,:;'|!()[\]]/.test(ch)) width += size * 0.32;
    else if (/[A-Z0-9mwMW%@#&]/.test(ch)) width += size * 0.64;
    else width += size * 0.55;
  }
  return width;
}

export function wrapText(text: string, maxWidth: number, size: number, maxLines: number) {
  const tokens = (text.match(tokenPattern) ?? [text]).flatMap((token) =>
    measureText(token.trim(), size) > maxWidth ? [...token] : [token],
  );
  const lines: string[] = [];
  let line = '';
  for (const token of tokens) {
    const next = line + token;
    if (line.trim() && measureText(next.trimEnd(), size) > maxWidth) {
      lines.push(line.trimEnd());
      line = token.trimStart();
    } else line = next;
  }
  if (line.trim()) lines.push(line.trimEnd());
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1]!;
  while (last.length > 1 && measureText(last + '…', size) > maxWidth) last = last.slice(0, -1);
  kept[maxLines - 1] = last + '…';
  return kept;
}

export const diagramType = { label: 13, detail: 12, message: 12, edge: 12 } as const;
const lineHeight = { label: 18, detail: 16, message: 16 };
const padX = 14;
const padY = 11;
const iconSize = 16;
const iconGap = 7;
const margin = 6;

export type Box = { x: number; y: number; w: number; h: number };
export type FlowNodeLayout = Box & {
  id: string;
  role: DiagramRole;
  lines: string[];
  detail: string[];
};
export type FlowEdgeLayout = {
  from: string;
  to: string;
  path: string;
  dashed: boolean;
  label?: { text: string; x: number; y: number; w: number };
};
export type FlowLayout = {
  width: number;
  height: number;
  nodes: FlowNodeLayout[];
  edges: FlowEdgeLayout[];
};

type FlowInput = Pick<FlowDiagram, 'nodes' | 'edges'>;
type Point = [number, number];

function cubicAt([p0, p1, p2, p3]: [Point, Point, Point, Point], t: number): Point {
  const u = 1 - t;
  const w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return [
    w[0]! * p0[0] + w[1]! * p1[0] + w[2]! * p2[0] + w[3]! * p3[0],
    w[0]! * p0[1] + w[1]! * p1[1] + w[2]! * p2[1] + w[3]! * p3[1],
  ];
}

function cubicMid(p0: Point, p1: Point, p2: Point, p3: Point): Point {
  return [(p0[0] + 3 * p1[0] + 3 * p2[0] + p3[0]) / 8, (p0[1] + 3 * p1[1] + 3 * p2[1] + p3[1]) / 8];
}

/** Layers by longest path after removing back edges, then orders each layer by barycenters. */
export function rankFlow({ nodes, edges }: FlowInput) {
  const ids = nodes.map((n) => n.id);
  const declared = new Map(ids.map((id, i) => [id, i]));
  const out = new Map(ids.map((id) => [id, [] as string[]]));
  const incoming = new Map(ids.map((id) => [id, 0]));
  for (const e of edges) {
    out.get(e.from)?.push(e.to);
    incoming.set(e.to, (incoming.get(e.to) ?? 0) + 1);
  }
  const state = new Map<string, 'open' | 'done'>();
  const back = new Set<string>();
  const visit = (id: string) => {
    state.set(id, 'open');
    for (const to of out.get(id) ?? []) {
      const seen = state.get(to);
      if (seen === 'open') back.add(id + '>' + to);
      else if (!seen) visit(to);
    }
    state.set(id, 'done');
  };
  for (const id of ids) if (incoming.get(id) === 0 && !state.has(id)) visit(id);
  for (const id of ids) if (!state.has(id)) visit(id);
  const forward = edges.filter((e) => !back.has(e.from + '>' + e.to));
  const rank = new Map(ids.map((id) => [id, 0]));
  const indegree = new Map(ids.map((id) => [id, 0]));
  for (const e of forward) indegree.set(e.to, indegree.get(e.to)! + 1);
  const queue = ids.filter((id) => indegree.get(id) === 0);
  while (queue.length) {
    const id = queue.shift()!;
    for (const e of forward) {
      if (e.from !== id) continue;
      rank.set(e.to, Math.max(rank.get(e.to)!, rank.get(id)! + 1));
      indegree.set(e.to, indegree.get(e.to)! - 1);
      if (indegree.get(e.to) === 0) queue.push(e.to);
    }
  }
  const layers: string[][] = Array.from({ length: Math.max(...rank.values()) + 1 }, () => []);
  for (const id of ids) layers[rank.get(id)!]!.push(id);
  for (let pass = 0; pass < 4; pass++) {
    const downward = pass % 2 === 0;
    const order = layers.map((_, i) => i);
    for (const r of downward ? order.slice(1) : order.slice(0, -1).reverse()) {
      const position = new Map(layers.flatMap((layer) => layer.map((id, i) => [id, i] as const)));
      layers[r] = layers[r]!.map((id) => {
        const near = forward
          .filter((e) => (downward ? e.to === id : e.from === id))
          .map((e) => position.get(downward ? e.from : e.to)!);
        const key = near.length ? near.reduce((a, b) => a + b, 0) / near.length : position.get(id)!;
        return { id, key };
      })
        .sort((a, b) => a.key - b.key || declared.get(a.id)! - declared.get(b.id)!)
        .map((entry) => entry.id);
    }
  }
  return { layers, rank, back };
}

export function layoutFlow(
  diagram: FlowInput,
  direction: 'right' | 'down',
  { nodeWidth = 168 }: { nodeWidth?: number } = {},
): FlowLayout {
  const { layers, rank, back } = rankFlow(diagram);
  const maxWidth = nodeWidth;
  const sized = diagram.nodes.map((node) => {
    const role = node.role ?? 'step';
    const iconSpace = role === 'step' ? 0 : iconSize + iconGap;
    const textMax = maxWidth - padX * 2 - iconSpace;
    const lines = wrapText(node.label, textMax, diagramType.label, 4);
    const detail = node.detail ? wrapText(node.detail, textMax, diagramType.detail, 2) : [];
    const textWidth = Math.max(
      ...lines.map((l) => measureText(l, diagramType.label)),
      ...detail.map((l) => measureText(l, diagramType.detail)),
    );
    return {
      id: node.id,
      role,
      lines,
      detail,
      w: Math.ceil(textWidth) + padX * 2 + iconSpace,
      h: padY * 2 + lines.length * lineHeight.label + detail.length * lineHeight.detail,
    };
  });
  // One width per diagram keeps the columns calm; long labels wrap instead of widening a box.
  const width = Math.min(maxWidth, Math.max(Math.min(112, maxWidth), ...sized.map((n) => n.w)));
  const byId = new Map(sized.map((n) => [n.id, { ...n, w: width, x: 0, y: 0 }]));
  const labelled = diagram.edges.some((e) => e.label);
  if (direction === 'right') {
    const gap = labelled ? 84 : 56;
    const stack = (layer: string[]) =>
      layer.reduce((sum, id) => sum + byId.get(id)!.h, 0) + 22 * (layer.length - 1);
    const tallest = Math.max(...layers.map(stack));
    layers.forEach((layer, r) => {
      let y = (tallest - stack(layer)) / 2;
      for (const id of layer) {
        const node = byId.get(id)!;
        node.x = r * (width + gap);
        node.y = y;
        y += node.h + 22;
      }
    });
  } else {
    const gap = labelled ? 66 : 48;
    const rowHeight = layers.map((layer) => Math.max(...layer.map((id) => byId.get(id)!.h)));
    const span = (layer: string[]) => layer.length * width + 24 * (layer.length - 1);
    const widest = Math.max(...layers.map(span));
    let y = 0;
    layers.forEach((layer, r) => {
      let x = (widest - span(layer)) / 2;
      for (const id of layer) {
        const node = byId.get(id)!;
        node.x = x;
        node.y = y + (rowHeight[r]! - node.h) / 2;
        x += width + 24;
      }
      y += rowHeight[r]! + gap;
    });
  }
  const points: Point[] = [];
  const boxes = [...byId.values()];
  // An edge that would pass behind another box bends around the boxes it skips; a cycle goes
  // around the opposite side, so the two kinds of detour do not share a channel.
  const blockedBy = (curve: [Point, Point, Point, Point], ends: Set<string>) =>
    boxes.some(
      (box) =>
        !ends.has(box.id) &&
        Array.from({ length: 19 }, (_, k) => cubicAt(curve, (k + 1) / 20)).some(
          ([x, y]) =>
            x > box.x - 4 && x < box.x + box.w + 4 && y > box.y - 4 && y < box.y + box.h + 4,
        ),
    );
  const between = (lo: number, hi: number, axis: 'x' | 'y') =>
    boxes.filter((box) =>
      axis === 'y' ? box.y + box.h > lo && box.y < hi : box.x + box.w > lo && box.x < hi,
    );
  // A cubic whose two inner control points sit on `side` only reaches three quarters of the way there.
  const reach = (from: number, clear: number) => from + (clear - from) / 0.75;
  const edges: FlowEdgeLayout[] = diagram.edges.map((edge) => {
    const a = byId.get(edge.from)!;
    const b = byId.get(edge.to)!;
    const loop = back.has(edge.from + '>' + edge.to);
    const span = Math.abs(rank.get(edge.from)! - rank.get(edge.to)!);
    let p: [Point, Point, Point, Point];
    if (direction === 'right' && !loop) {
      const s: Point = [a.x + a.w, a.y + a.h / 2];
      const t: Point = [b.x, b.y + b.h / 2];
      const d = Math.max(24, (t[0] - s[0]) / 2);
      p = [s, [s[0] + d, s[1]], [t[0] - d, t[1]], t];
      if (blockedBy(p, new Set([a.id, b.id]))) {
        const s2: Point = [a.x + a.w / 2, a.y];
        const t2: Point = [b.x + b.w / 2, b.y];
        const top = Math.min(...between(s2[0], t2[0], 'x').map((box) => box.y), s2[1], t2[1]) - 16;
        const side = reach(Math.min(s2[1], t2[1]), top);
        p = [s2, [s2[0], side], [t2[0], side], t2];
      }
    } else if (direction === 'down' && !loop) {
      const s: Point = [a.x + a.w / 2, a.y + a.h];
      const t: Point = [b.x + b.w / 2, b.y];
      const d = Math.max(20, (t[1] - s[1]) / 2);
      p = [s, [s[0], s[1] + d], [t[0], t[1] - d], t];
      if (blockedBy(p, new Set([a.id, b.id]))) {
        const s2: Point = [a.x + a.w, a.y + a.h / 2];
        const t2: Point = [b.x + b.w, b.y + b.h / 2];
        const right =
          Math.max(...between(s2[1], t2[1], 'y').map((box) => box.x + box.w), s2[0], t2[0]) + 16;
        const side = reach(Math.max(s2[0], t2[0]), right);
        p = [s2, [side, s2[1]], [side, t2[1]], t2];
      }
    } else if (direction === 'right') {
      const s: Point = [a.x + a.w / 2, a.y + a.h];
      const t: Point = [b.x + b.w / 2, b.y + b.h];
      const lo = Math.min(s[0], t[0]);
      const hi = Math.max(s[0], t[0]);
      const bottom =
        Math.max(...between(lo, hi, 'x').map((box) => box.y + box.h), s[1], t[1]) + 14 + 10 * span;
      const side = reach(Math.max(s[1], t[1]), bottom);
      p = [s, [s[0], side], [t[0], side], t];
    } else {
      const s: Point = [a.x, a.y + a.h / 2];
      const t: Point = [b.x, b.y + b.h / 2];
      const lo = Math.min(s[1], t[1]);
      const hi = Math.max(s[1], t[1]);
      const left =
        Math.min(...between(lo, hi, 'y').map((box) => box.x), s[0], t[0]) - 14 - 10 * span;
      const side = reach(Math.min(s[0], t[0]), left);
      p = [s, [side, s[1]], [side, t[1]], t];
    }
    points.push(...p);
    const [mx, my] = cubicMid(...p);
    const label = edge.label
      ? { text: edge.label, x: mx, y: my, w: measureText(edge.label, diagramType.edge) + 14 }
      : undefined;
    if (label) points.push([mx - label.w / 2, my - 10], [mx + label.w / 2, my + 10]);
    return {
      from: edge.from,
      to: edge.to,
      dashed: Boolean(edge.dashed),
      path: `M ${p[0].join(' ')} C ${p[1].join(' ')}, ${p[2].join(' ')}, ${p[3].join(' ')}`,
      ...(label && { label }),
    };
  });
  const nodes = diagram.nodes.map((n) => byId.get(n.id)!);
  for (const n of nodes) points.push([n.x, n.y], [n.x + n.w, n.y + n.h]);
  const minX = Math.min(...points.map((pt) => pt[0])) - margin;
  const minY = Math.min(...points.map((pt) => pt[1])) - margin;
  const maxX = Math.max(...points.map((pt) => pt[0])) + margin;
  const maxY = Math.max(...points.map((pt) => pt[1])) + margin;
  const shift = (x: number, y: number): Point => [round(x - minX), round(y - minY)];
  return {
    width: Math.ceil(maxX - minX),
    height: Math.ceil(maxY - minY),
    nodes: nodes.map((n) => {
      const [x, y] = shift(n.x, n.y);
      return { ...n, x, y };
    }),
    edges: edges.map((e) => ({
      ...e,
      path: e.path.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, x: string, y: string) =>
        shift(Number(x), Number(y)).join(' '),
      ),
      ...(e.label && {
        label: { ...e.label, x: round(e.label.x - minX), y: round(e.label.y - minY) },
      }),
    })),
  };
}

const round = (n: number) => Math.round(n * 10) / 10;

/**
 * Keeps the model's preferred direction while it fits the space; a long chain that would have to
 * shrink its text turns the other way when that fits better.
 */
export function pickFlowDirection(
  diagram: FlowInput,
  preferred: 'right' | 'down',
  available: number,
  options?: { nodeWidth?: number },
): 'right' | 'down' {
  const fit = (direction: 'right' | 'down') =>
    Math.min(1, available / layoutFlow(diagram, direction, options).width);
  const mine = fit(preferred);
  if (mine >= 0.92) return preferred;
  const other = preferred === 'right' ? 'down' : 'right';
  return fit(other) > mine ? other : preferred;
}

export type SequenceParticipantLayout = Box & {
  id: string;
  role: DiagramRole;
  lines: string[];
  center: number;
};
export type SequenceMessageLayout = {
  index: number;
  from: string;
  to: string;
  self: boolean;
  reply: boolean;
  /** Arrow from x1 to x2 at height y; a self message loops to the right of x1. */
  x1: number;
  x2: number;
  y: number;
  lines: string[];
  labelX: number;
  labelTop: number;
};
export type SequenceLayout = {
  width: number;
  height: number;
  participants: SequenceParticipantLayout[];
  messages: SequenceMessageLayout[];
  lifelineTop: number;
  lifelineBottom: number;
};

export function layoutSequence(
  { participants, messages }: Pick<SequenceDiagram, 'participants' | 'messages'>,
  { compact = false }: { compact?: boolean } = {},
): SequenceLayout {
  // The compact variant is for phones: narrower columns, wrapped messages and no header icons.
  const order = new Map(participants.map((p, i) => [p.id, i]));
  const heads = participants.map((p) => {
    const role = p.role ?? 'step';
    const iconSpace = role === 'step' || compact ? 0 : iconSize + iconGap;
    const lines = wrapText(p.label, (compact ? 64 : 132) - iconSpace, diagramType.label, 2);
    const textWidth = Math.max(...lines.map((l) => measureText(l, diagramType.label)));
    const pad = compact ? 8 : padX;
    const [min, max] = compact ? [56, 84] : [92, 164];
    return {
      id: p.id,
      role,
      lines,
      w: Math.min(max, Math.max(min, Math.ceil(textWidth) + pad * 2 + iconSpace)),
    };
  });
  const headHeight = padY * 2 + Math.max(...heads.map((h) => h.lines.length)) * lineHeight.label;
  const wrapped = messages.map((m) =>
    wrapText(m.text, compact ? 104 : 196, diagramType.message, compact ? 3 : 2),
  );
  const gaps = heads.slice(1).map((h, k) => (heads[k]!.w + h.w) / 2 + (compact ? 10 : 28));
  messages.forEach((m, i) => {
    const a = order.get(m.from)!;
    const b = order.get(m.to)!;
    const need =
      Math.max(...wrapped[i]!.map((l) => measureText(l, diagramType.message))) +
      (compact ? 30 : 44);
    if (a === b) {
      if (a < gaps.length) gaps[a] = Math.max(gaps[a]!, need + 24);
      return;
    }
    const lo = Math.min(a, b);
    const span = Math.abs(a - b);
    for (let k = lo; k < lo + span; k++) gaps[k] = Math.max(gaps[k]!, need / span);
  });
  const centers = [heads[0]!.w / 2];
  gaps.forEach((gap, k) => centers.push(centers[k]! + gap));
  const placed = heads.map((h, i) => ({
    ...h,
    center: centers[i]!,
    x: centers[i]! - h.w / 2,
    y: 0,
    h: headHeight,
  }));
  let y = headHeight + 26;
  const laid = messages.map((m, i) => {
    const lines = wrapped[i]!;
    const a = placed[order.get(m.from)!]!.center;
    const b = placed[order.get(m.to)!]!.center;
    const self = m.from === m.to;
    const labelTop = y;
    const arrowY = y + lines.length * lineHeight.message + 6;
    y = arrowY + (self ? 34 : 22);
    return {
      index: i,
      from: m.from,
      to: m.to,
      self,
      reply: Boolean(m.reply),
      x1: a,
      x2: self ? a : b,
      y: arrowY,
      lines,
      labelX: self ? a + 40 : (a + b) / 2,
      labelTop,
    };
  });
  const lastSelfLabel = Math.max(
    0,
    ...laid
      .filter((m) => m.self)
      .map(
        (m) => m.labelX + Math.max(...m.lines.map((l) => measureText(l, diagramType.message))) + 8,
      ),
  );
  const right = Math.max(placed.at(-1)!.x + placed.at(-1)!.w, lastSelfLabel);
  return {
    width: Math.ceil(right + margin * 2),
    height: Math.ceil(y + margin * 2),
    participants: placed.map((p) => ({
      ...p,
      x: round(p.x + margin),
      y: margin,
      center: round(p.center + margin),
    })),
    messages: laid.map((m) => ({
      ...m,
      x1: round(m.x1 + margin),
      x2: round(m.x2 + margin),
      y: round(m.y + margin),
      labelX: round(m.labelX + margin),
      labelTop: round(m.labelTop + margin),
    })),
    lifelineTop: headHeight + margin,
    lifelineBottom: Math.ceil(y - 8 + margin),
  };
}
