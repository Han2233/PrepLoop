import { z } from 'zod';

const text = z.string().trim().min(1);
export const diagramNodeId = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,23}$/);

/** What a box stands for; the renderer turns it into an icon and a quiet fill, never a status color. */
export const diagramRoles = [
  'step',
  'person',
  'service',
  'store',
  'queue',
  'decision',
  'event',
  'outcome',
] as const;
export type DiagramRole = (typeof diagramRoles)[number];
const role = z.enum(diagramRoles);

const flowNode = z.strictObject({
  id: diagramNodeId,
  label: text.max(40),
  detail: text.max(60).optional(),
  role: role.optional(),
});
const flowEdge = z.strictObject({
  from: diagramNodeId,
  to: diagramNodeId,
  label: text.max(16).optional(),
  dashed: z.boolean().optional(),
});

export const diagramBranchSchema = z.strictObject({
  id: diagramNodeId,
  label: text.max(40),
  activeIds: z.array(text.max(40)).min(1).max(16),
  note: text.max(240).optional(),
});
export type DiagramBranch = z.infer<typeof diagramBranchSchema>;

export const flowDiagramSchema = z
  .strictObject({
    kind: z.literal('flow'),
    direction: z.enum(['right', 'down']),
    nodes: z.array(flowNode).min(2).max(10),
    edges: z.array(flowEdge).min(1).max(16),
    branches: z.array(diagramBranchSchema).min(1).max(6).optional(),
    caption: text.max(480),
  })
  .superRefine(({ nodes, edges, branches }, ctx) => {
    const ids = new Set(nodes.map((n) => n.id));
    if (ids.size !== nodes.length || new Set(nodes.map((n) => n.label)).size !== nodes.length)
      ctx.addIssue({
        code: 'custom',
        path: ['nodes'],
        message: 'Use distinct node ids and labels.',
      });
    const pairs = new Set<string>();
    edges.forEach((edge, i) => {
      const pair = edge.from + '>' + edge.to;
      if (!ids.has(edge.from) || !ids.has(edge.to) || edge.from === edge.to || pairs.has(pair))
        ctx.addIssue({
          code: 'custom',
          path: ['edges', i],
          message: 'Connect two different declared nodes, once per direction.',
        });
      pairs.add(pair);
    });
    const used = new Set(edges.flatMap((e) => [e.from, e.to]));
    if (nodes.some((n) => !used.has(n.id)))
      ctx.addIssue({
        code: 'custom',
        path: ['nodes'],
        message: 'Connect every node to the diagram.',
      });
    if (branches) {
      const branchIds = new Set<string>();
      branches.forEach((branch, i) => {
        if (branchIds.has(branch.id)) {
          ctx.addIssue({
            code: 'custom',
            path: ['branches', i, 'id'],
            message: 'Use distinct branch ids.',
          });
        }
        branchIds.add(branch.id);
        if (branch.activeIds.some((activeId) => !ids.has(activeId) && !pairs.has(activeId))) {
          ctx.addIssue({
            code: 'custom',
            path: ['branches', i, 'activeIds'],
            message: 'Branch activeIds must reference declared nodes or edges.',
          });
        }
      });
    }
  });
export type FlowDiagram = z.infer<typeof flowDiagramSchema>;

const participant = z.strictObject({
  id: diagramNodeId,
  label: text.max(24),
  role: role.optional(),
});
const message = z.strictObject({
  from: diagramNodeId,
  to: diagramNodeId,
  text: text.max(60),
  reply: z.boolean().optional(),
});

export const sequenceDiagramSchema = z
  .strictObject({
    kind: z.literal('sequence'),
    participants: z.array(participant).min(2).max(6),
    messages: z.array(message).min(1).max(12),
    branches: z.array(diagramBranchSchema).min(1).max(6).optional(),
    caption: text.max(480),
  })
  .superRefine(({ participants, messages, branches }, ctx) => {
    const ids = new Set(participants.map((p) => p.id));
    if (
      ids.size !== participants.length ||
      new Set(participants.map((p) => p.label)).size !== participants.length
    )
      ctx.addIssue({
        code: 'custom',
        path: ['participants'],
        message: 'Use distinct participant ids and labels.',
      });
    messages.forEach((m, i) => {
      if (!ids.has(m.from) || !ids.has(m.to))
        ctx.addIssue({
          code: 'custom',
          path: ['messages', i],
          message: 'Send messages only between declared participants.',
        });
    });
    const used = new Set(messages.flatMap((m) => [m.from, m.to]));
    if (participants.some((p) => !used.has(p.id)))
      ctx.addIssue({
        code: 'custom',
        path: ['participants'],
        message: 'Every participant must send or receive a message.',
      });
    if (branches) {
      const branchIds = new Set<string>();
      const validMessageNums = new Set(messages.map((_, i) => String(i + 1)));
      branches.forEach((branch, i) => {
        if (branchIds.has(branch.id)) {
          ctx.addIssue({
            code: 'custom',
            path: ['branches', i, 'id'],
            message: 'Use distinct branch ids.',
          });
        }
        branchIds.add(branch.id);
        if (
          branch.activeIds.some((activeId) => !ids.has(activeId) && !validMessageNums.has(activeId))
        ) {
          ctx.addIssue({
            code: 'custom',
            path: ['branches', i, 'activeIds'],
            message: 'Branch activeIds must reference declared participants or message numbers.',
          });
        }
      });
    }
  });
export type SequenceDiagram = z.infer<typeof sequenceDiagramSchema>;

// Lessons written before ADR-0027 stored a bounded Mermaid dialect. It is read back into the
// same structures so old lessons get the new drawing without being regenerated.
const legacyNode = /^([A-Za-z][A-Za-z0-9_]*)\["([^"<>[\]{};&\\]{1,60})"\]$/u;
const legacyEdge = /^([A-Za-z][A-Za-z0-9_]*)\s+-->\s+([A-Za-z][A-Za-z0-9_]*)$/u;
const legacyParticipant = /^participant ([A-Za-z][A-Za-z0-9_]*) as ([^<>;&\\]{1,40})$/u;
const legacyMessage =
  /^([A-Za-z][A-Za-z0-9_]*)(->>|-->>)([A-Za-z][A-Za-z0-9_]*):\s*([^<>;&\\]{1,85})$/u;

type LegacyFlow = Omit<FlowDiagram, 'caption'>;
type LegacySequence = Omit<SequenceDiagram, 'caption'>;

export function parseLegacyMermaid(code: string): LegacyFlow | LegacySequence | null {
  const [header, ...lines] = code
    .trim()
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length > 24) return null;
  if (header === 'sequenceDiagram') {
    const participants: LegacySequence['participants'] = [];
    const messages: LegacySequence['messages'] = [];
    for (const line of lines) {
      const named = legacyParticipant.exec(line);
      if (named) {
        participants.push({ id: named[1]!, label: named[2]!.trim() });
        continue;
      }
      const sent = legacyMessage.exec(line);
      if (!sent) return null;
      messages.push({
        from: sent[1]!,
        to: sent[3]!,
        text: sent[4]!.trim(),
        ...(sent[2] === '-->>' && { reply: true }),
      });
    }
    const ids = new Set(participants.map((p) => p.id));
    if (participants.length < 2 || messages.some((m) => !ids.has(m.from) || !ids.has(m.to)))
      return null;
    return { kind: 'sequence', participants, messages };
  }
  if (header !== 'flowchart TD' && header !== 'flowchart LR') return null;
  const nodes: LegacyFlow['nodes'] = [];
  const edges: LegacyFlow['edges'] = [];
  for (const line of lines) {
    const named = legacyNode.exec(line);
    if (named) {
      nodes.push({ id: named[1]!, label: named[2]! });
      continue;
    }
    const link = legacyEdge.exec(line);
    if (!link) return null;
    edges.push({ from: link[1]!, to: link[2]! });
  }
  const ids = new Set(nodes.map((n) => n.id));
  if (nodes.length < 2 || edges.some((e) => !ids.has(e.from) || !ids.has(e.to))) return null;
  return { kind: 'flow', direction: header === 'flowchart LR' ? 'right' : 'down', nodes, edges };
}
