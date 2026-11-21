import { expect, it, vi } from 'vitest';
import { createModelAdapter } from '../../ai/model';
import { FakeLLM } from '../../ai/fake';
import { loadRoleConfig } from '../../content/load-role-config';
import { loadKnowledgeCards } from '../../content/load-knowledge-cards';
import { lessonDiagramRenderer } from '../../domain/lesson-diagram';
import { tutorSchema } from '../../agents/tutor/schema';
import { practiceSchema } from '../../../lib/lesson';
import { prepareLesson, runLesson } from './index';

it.each([
  ['backend', 'backend.cache.invalidation'],
  ['ai_app', 'ai_app.rag.retrieval'],
] as const)(
  'generates a scoped %s lesson and maps citations back to the original snapshot',
  async (roleId, skillId) => {
    const role = await loadRoleConfig(roleId);
    const input = prepareLesson(role, await loadKnowledgeCards(role), skillId, null)!;
    expect(input.materials.feedback).toBeNull();
    expect(input.retrieval.hits.length).toBeGreaterThan(0);
    if (roleId === 'ai_app') expect(input.materials.requirements.join('')).toContain('召回段落');
    const fake = new FakeLLM();
    const recordCall = vi.fn();
    const { content, call } = await runLesson(
      input,
      { evalRunId: 'unit', recordCall },
      undefined,
      createModelAdapter(fake, 'fake').generateStructured,
    );
    expect(content.skillId).toBe(skillId);
    expect(content.sourcePassageIds).toEqual([input.retrieval.hits[0]!.passageId]);
    expect(content.steps[0]!.sourcePassageIds).toEqual(content.sourcePassageIds);
    expect(call.promptRef).toMatch(/^tutor\.lesson@/);
    expect(recordCall).toHaveBeenCalledTimes(1);
    const render = await lessonDiagramRenderer();
    const svg = render(content.steps[0]!.diagram!.code);
    expect(svg).toContain('<svg');
    expect(svg).not.toContain('@import');
    const schema = tutorSchema(1, render);
    const draft = {
      title: content.title,
      objectives: content.objectives,
      practice: content.practice,
      steps: content.steps.map((s) => ({
        title: s.title,
        body: s.body,
        narration: s.narration,
        diagram: s.diagram,
        check: s.check,
        sourceNumbers: s.sourcePassageIds.length ? [2] : [],
      })),
    };
    expect(schema.safeParse(draft).success).toBe(false);
    draft.steps[0]!.sourceNumbers = [1];
    expect(schema.safeParse(draft).success).toBe(true);
  },
);

it('checks Mermaid syntax, message endpoints and bounded diagrams before rendering', async () => {
  const render = await lessonDiagramRenderer();
  const seq =
    'sequenceDiagram\nparticipant R as 读者\nparticipant C as 缓存\nR->>C: 查询价格\nC-->>R: 返回旧值';
  expect(render(seq)).toContain('返回旧值');
  for (const code of [
    seq.replace('R->>C', 'X->>C'),
    seq + '\nunsupported syntax',
    'flowchart TD\nA --> B',
    'flowchart TD\nA["断开的节点"]',
  ])
    expect(render(code)).toBeNull();
});

it('rejects a single-choice answer outside the options and duplicate options', () => {
  const question = {
    kind: 'single_choice',
    prompt: '先检查哪个阶段？',
    options: ['候选', '上下文'],
    answer: '候选',
    explanation: '先看候选是否保留了证据。',
  };
  expect(practiceSchema.safeParse(question).success).toBe(true);
  expect(practiceSchema.safeParse({ ...question, answer: 'A' }).success).toBe(false);
  expect(practiceSchema.safeParse({ ...question, options: ['候选', '候选'] }).success).toBe(false);
});
