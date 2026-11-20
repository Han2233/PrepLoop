import { describe, expect, it, vi } from 'vitest';
import { FakeLLM } from '../../ai/fake';
import { createModelAdapter } from '../../ai/model';
import { planPreparation } from './index';
import { plannerSchema, type PlannerDraft, type PlannerMaterials } from './schema';

const materials: PlannerMaterials = {
  roleName: '测试岗位',
  skills: [{ skillId: 'example.data.index', title: '联合索引', area: '数据' }],
  documents: { resume: '维护一份测试用清单。', job_description: '练习解释联合索引的顺序。' },
};
const item: PlannerDraft['items'][number] = {
  skillId: 'example.data.index',
  priority: 'high',
  reason: '岗位要求解释索引顺序。用两个查询画出索引访问路径。',
  evidence: [{ source: 'job_description', quote: '解释联合索引的顺序' }],
};
const schema = plannerSchema(materials);
describe('planner output grounding', () => {
  it('allows a JD-only requirement or an empty plan', () => {
    expect(schema.safeParse({ items: [item] }).success).toBe(true);
    expect(schema.safeParse({ items: [] }).success).toBe(true);
  });
  it.each([
    [{ ...item, skillId: 'foreign.role.skill' }],
    [item, item],
    [{ ...item, evidence: [] }],
    [{ ...item, evidence: [{ source: 'resume', quote: item.evidence[0]!.quote }] }],
    [{ ...item, evidence: [{ source: 'job_description', quote: '解释…顺序' }] }],
    [{ ...item, evidence: [...item.evidence, ...item.evidence] }],
    [{ ...item, status: 'gap_found' }],
  ])('rejects unsupported skills, citations and extra claims (%#)', (...items) => {
    expect(schema.safeParse({ items }).success).toBe(false);
  });
  it('keeps the system prompt stable and private while the offline result follows the documents', async () => {
    const transport = new FakeLLM();
    const complete = vi.spyOn(transport, 'complete');
    const adapter = createModelAdapter(transport, 'fake');
    const recordCall = vi.fn();
    const run = (input: PlannerMaterials) =>
      planPreparation(
        input,
        { evalRunId: 'scratch', recordCall },
        undefined,
        adapter.generateStructured,
      );
    const first = await run(materials);
    const second = await run({
      ...materials,
      documents: { resume: '其它经历。', job_description: '其它要求。' },
    });
    expect(first.output.items[0]?.evidence).toEqual([
      { source: 'job_description', quote: materials.documents.job_description },
    ]);
    expect(second.output.items).toEqual([]);
    expect(first.promptRef).toBe(second.promptRef);
    expect(complete.mock.calls[0]![0].system).not.toContain(materials.documents.job_description);
    expect(JSON.stringify(recordCall.mock.calls)).not.toContain(materials.documents.resume);
  });
  it('keeps an offline quotation with astral characters within the same range as the live schema', async () => {
    const documents = { ...materials.documents, job_description: '联合索引 ' + '📝'.repeat(180) };
    const adapter = createModelAdapter(new FakeLLM(), 'fake');
    const result = await planPreparation(
      { ...materials, documents },
      { evalRunId: 'scratch', recordCall: vi.fn() },
      undefined,
      adapter.generateStructured,
    );
    const quote = result.output.items[0]!.evidence[0]!.quote;
    expect(quote.length).toBeLessThanOrEqual(240);
    expect(documents.job_description.startsWith(quote)).toBe(true);
    expect([...quote].at(-1)).toBe('📝');
  });
});
