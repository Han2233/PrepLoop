import { lessonSchema } from '../../../lib/lesson';
import { generateLesson, type LessonMaterials } from '../../agents/tutor';
import type { generateStructured } from '../../ai';
import type { CallContext } from '../../ai/call-record';
import type { KnowledgeCard } from '../../content/knowledge-card';
import type { RoleConfig } from '../../content/role-config';
import { searchKnowledgeCards, tokenize } from '../../retrieval/search-knowledge-cards';

export function prepareLesson(
  role: RoleConfig,
  cards: readonly KnowledgeCard[],
  skillId: string,
  feedback: LessonMaterials['feedback'],
) {
  const skill = role.skills
    .flatMap((a) => a.topics)
    .find((t) => t.skillId === skillId && !t.deprecated);
  if (!skill) return null;
  const criteria = role.criteria
    .filter((c) => c.skillId === skillId && !c.deprecated)
    .map((c) => c.description);
  const query = [skill.title, ...criteria, feedback?.question, feedback?.claim]
    .filter(Boolean)
    .join('\n');
  const retrieval = searchKnowledgeCards(role.roleId, cards, { query, skillIds: [skillId] });
  // Role packs cover many topics. Only pass the teaching activity most relevant to this skill.
  const terms = new Set(
    tokenize([skill.title, ...criteria, ...retrieval.hits.map((h) => h.text)].join('\n')),
  );
  const requirements = role.lessonRequirements
    .map((text) => ({
      text,
      matches: [...new Set(tokenize(text))].filter((t) => t.length > 1 && terms.has(t)).length,
    }))
    .filter((r) => r.matches > 0)
    .sort((a, b) => b.matches - a.matches)
    .slice(0, 1)
    .map((r) => r.text);
  const materials: LessonMaterials = {
    role: role.name,
    skill: skill.title,
    criteria,
    requirements,
    feedback,
    passages: retrieval.hits.map((h, i) => ({ number: i + 1, title: h.title, text: h.text })),
  };
  return { skillId, retrieval, materials };
}

export async function runLesson(
  input: NonNullable<ReturnType<typeof prepareLesson>>,
  ctx: CallContext,
  signal?: AbortSignal,
  generate?: typeof generateStructured,
) {
  const { output, ...call } = await generateLesson(input.materials, ctx, signal, generate);
  const steps = output.steps.map(({ sourceNumbers, ...step }, i) => ({
    ...step,
    id: 'step-' + (i + 1),
    sourcePassageIds: [
      ...new Set(sourceNumbers.map((n) => input.retrieval.hits[n - 1]!.passageId)),
    ],
  }));
  const content = lessonSchema.parse({
    ...output,
    skillId: input.skillId,
    steps,
    sourcePassageIds: [...new Set(steps.flatMap((s) => s.sourcePassageIds))],
  });
  return { content, call };
}
