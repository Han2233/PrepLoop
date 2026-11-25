import type { SkillStatus } from './review-status';

export type MapTopic = {
  id: string;
  title: string;
  status: SkillStatus;
  source: string;
  at: Date | null;
};
export type MapArea = { id: string; title: string; topics: MapTopic[] };
export type RouteArea = { title: string; skillIds: string[] };
export type MapFilter = { status?: SkillStatus; skill?: string };
/** One area as the skill map shows it: progress over all its skills, tiles for the filtered ones. */
export type MapSection = {
  id: string;
  title: string;
  all: MapTopic[];
  shown: MapTopic[];
  open: boolean;
};

/** Address of the skill map with its filter and selected skill, so either can be reopened. */
export function skillMapPath(projectId: string, status?: SkillStatus, skill?: string) {
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (skill) params.set('skill', skill);
  return (
    '/projects/' +
    projectId +
    '/skills' +
    (params.size ? '?' + params : '') +
    (skill ? '#skill-record' : '')
  );
}

/**
 * Splits the role's skills into the project's route, in route order, and the remaining skills by
 * area (O1-30). Route areas start open; the remaining areas start folded unless the project has
 * no route, a status filter is on, or they hold the selected skill, so a filtered or selected
 * skill is never hidden in a folded area.
 */
export function skillMapSections(
  areas: MapArea[],
  route: RouteArea[] | null,
  filter: MapFilter,
): { route: MapSection[] | null; rest: MapSection[] } {
  const byId = new Map(areas.flatMap((a) => a.topics.map((t) => [t.id, t] as const)));
  const placed = new Set<string>();
  const section = (id: string, title: string, all: MapTopic[], open: boolean): MapSection => ({
    id,
    title,
    all,
    shown: all.filter((t) => !filter.status || t.status === filter.status),
    open: open || !!filter.status || all.some((t) => t.id === filter.skill),
  });
  const routeSections = route?.map((area, i) =>
    section(
      'route-' + (i + 1),
      area.title,
      area.skillIds.flatMap((id) => {
        const topic = byId.get(id);
        if (!topic || placed.has(id)) return [];
        placed.add(id);
        return [topic];
      }),
      true,
    ),
  );
  const rest = areas.map((area) =>
    section(
      area.id,
      area.title,
      area.topics.filter((t) => !placed.has(t.id)),
      !route,
    ),
  );
  return {
    route: routeSections ? routeSections.filter((s) => s.all.length) : null,
    rest: rest.filter((s) => s.all.length),
  };
}
