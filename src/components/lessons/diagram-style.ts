import {
  Database,
  Flag,
  ListOrdered,
  Server,
  Split,
  User,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { DiagramRole } from '@/lib/flow-diagram';

// Roles only change the icon and a quiet fill. Status and issue colors stay reserved (frontend.md 第 3 节).
export const roleIcons: Partial<Record<DiagramRole, LucideIcon>> = {
  person: User,
  service: Server,
  store: Database,
  queue: ListOrdered,
  decision: Split,
  event: Zap,
  outcome: Flag,
};

export const roleBox: Record<DiagramRole, string> = {
  step: 'fill-card stroke-border-strong',
  person: 'fill-card stroke-border-strong',
  service: 'fill-card stroke-border-strong',
  store: 'fill-muted stroke-border-strong',
  queue: 'fill-muted stroke-border-strong',
  decision: 'fill-primary-soft stroke-raised-border',
  event: 'fill-card stroke-border-strong',
  outcome: 'fill-card stroke-primary',
};

export const focusBox = 'fill-primary-soft stroke-primary';

/** Stable per-content ids for SVG markers; identical diagrams may share them safely. */
export function diagramKey(value: unknown) {
  let hash = 2166136261;
  for (const ch of JSON.stringify(value)) {
    hash ^= ch.codePointAt(0)!;
    hash = Math.imul(hash, 16777619);
  }
  return 'dg' + (hash >>> 0).toString(36);
}
