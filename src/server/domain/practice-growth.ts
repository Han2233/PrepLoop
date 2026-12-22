import { hasJoinedQuestions } from './question-scope';
import { selectInterviewLibraryAngles, type InterviewLibraryAngle } from './interview-library';

export interface PracticeSeed {
  area: number;
  core: boolean;
  duty: string;
  skillId: string;
  title: string;
  exercise: string;
  criteria: string[];
  angleId?: string;
}
export interface GrowthTarget {
  area: number;
  duty: string;
  title: string;
  angle: InterviewLibraryAngle;
}

export function missingQuestions(
  seeds: PracticeSeed[],
  answered: ReadonlySet<string>,
  desired: number,
  area?: number,
) {
  const unused = new Set(
    seeds
      .filter((s) => (area === undefined || s.area === area) && !answered.has(s.skillId))
      .map((s) => s.skillId),
  );
  return Math.max(0, desired - unused.size);
}

// Allocate slots across actual duties. An angle is inspiration, never a new duty.
export function growthTargets(
  roleName: string,
  seeds: PracticeSeed[],
  answered: ReadonlySet<string>,
  amount: number,
  batch: number,
  area?: number,
) {
  const routes = new Map<string, PracticeSeed[]>();
  for (const seed of seeds) {
    if (area !== undefined && area !== seed.area) continue;
    const group = routes.get(seed.duty) ?? [];
    group.push(seed);
    routes.set(seed.duty, group);
  }
  const candidates = [...routes.values()].map((group, i) => {
    const original = group.find((s) => !s.angleId) ?? group[0]!;
    return {
      group,
      original,
      offset: i,
      slots: 0,
      unused: group.filter((s) => !answered.has(s.skillId)).length,
    };
  });
  const out: GrowthTarget[] = [];
  for (let i = 0; i < amount && candidates.length; i++) {
    const position = (n: number) =>
      (n + candidates.length - (batch % candidates.length)) % candidates.length;
    candidates.sort(
      (a, b) =>
        a.slots - b.slots ||
        a.unused - b.unused ||
        Number(b.original.core) - Number(a.original.core) ||
        a.group.length - b.group.length ||
        position(a.offset) - position(b.offset),
    );
    const c = candidates[0]!;
    const { area: idx, duty, title } = c.original;
    const used = new Set([
      ...c.group.map((s) => s.angleId),
      ...out.filter((t) => t.duty === duty).map((t) => t.angle.id),
    ]);
    const all = selectInterviewLibraryAngles({ roleName, duty, skill: title, limit: 10 });
    const angles = all.filter((a) => !used.has(a.id));
    const options = angles.length ? angles : all;
    const angle = options[(batch + i) % options.length]!;
    out.push({ area: idx, duty, title, angle });
    c.slots++;
  }
  return out;
}

function signature(question: string) {
  return question
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\d+(?:[.,]\d+)*/gu, '#')
    .replace(/[\p{P}\p{Z}\s]/gu, '');
}
export function freshQuestion(prior: readonly { exercise: string }[], question: string) {
  if (
    /^(?:还是(?:那|刚才|上次)|接着上|前面提到|回到刚才|刚才说的|根据上[述文]|沿用上|继续上)/u.test(
      question.trim(),
    )
  )
    return false;
  const normalized = question.normalize('NFKC');
  if (
    hasJoinedQuestions(normalized) ||
    /\?.*\?|[,;。]\s*(?:并且?|还有|然后|再|同时|另外|以及)(?:请|你)?(?:会|要)?(?:怎么|怎样|如何|什么|谁|哪|为什么|解释|说明|列出|给出|采取|设计|制定|设定)/u.test(
      normalized,
    )
  )
    return false;
  const value = signature(question);
  return value !== '' && !prior.some((t) => signature(t.exercise) === value);
}
