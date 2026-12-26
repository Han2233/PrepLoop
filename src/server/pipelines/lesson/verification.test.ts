import { it, expect, vi } from 'vitest';
import { FakeLLM } from '../../ai/fake';
import { createModelAdapter } from '../../ai/model';
import { loadKnowledgeCards } from '../../content/load-knowledge-cards';
import { loadRoleConfig } from '../../content/load-role-config';
import { prepareLesson, runLesson, lessonProgressSchema } from './index';
import { planJudgment } from '../../agents/tutor/judgment';
import { checkClaims, mergeClaims } from '../../agents/tutor/claims';
import { publicCourseSpec } from '../../services/public-lessons';

const model = createModelAdapter(new FakeLLM(), 'fake').generateStructured;
const ctx = { evalRunId: 'test', recordCall: vi.fn() };
async function fixture() {
  const role = await loadRoleConfig('backend');
  const input = prepareLesson(
    role,
    await loadKnowledgeCards(role),
    'backend.cache.invalidation',
    null,
  )!;
  const result = await runLesson(input, ctx, undefined, model);
  return { input, result };
}

it('rejects a plan that disagrees with its own data before a draft can start', async () => {
  const { input, result } = await fixture();
  const output = result.plan!.output;
  const content = JSON.stringify({
    ...output,
    workedExample: {
      ...output.workedExample,
      probe: { kind: 'sets', before: ['a', 'b'], after: ['a'], change: 'gain' },
    },
  });
  const generate = createModelAdapter(
    new FakeLLM({ 'lesson.plan': [{ content }, { content }] }),
    'fake',
  ).generateStructured;
  await expect(planJudgment(input.materials, ctx, undefined, generate)).rejects.toMatchObject({
    code: 'invalid_schema',
  });
});
it('uses source candidates before the example and does not reselect them during resume', async () => {
  const { input, sources } = await publicCourseSpec('software.request-idempotency');
  const calls: string[] = [];
  const inspect: typeof model = async (arg) => {
    calls.push(arg.purpose);
    if (arg.purpose === 'lesson.plan') expect(arg.messages[0]!.content).toContain('candidates');
    return model(arg);
  };
  const save = vi.fn<NonNullable<Parameters<typeof runLesson>[5]>>(async () => {});
  await runLesson(
    input,
    ctx,
    undefined,
    inspect,
    undefined,
    save,
    [],
    sources,
    true,
    false,
    false,
    true,
  );
  expect(calls[0]).toBe('lesson.plan');
  expect(calls).not.toContain('lesson.select_sources');
  expect(calls).toContain('lesson.listen');
  expect(calls).toContain('lesson.challenge');
  const snapshot = lessonProgressSchema.parse(JSON.parse(JSON.stringify(save.mock.lastCall![1])));
  expect(snapshot.audit?.proof).toBeDefined();
  calls.length = 0;
  await runLesson(
    input,
    ctx,
    undefined,
    inspect,
    snapshot,
    undefined,
    [],
    sources,
    true,
    false,
    false,
    true,
  );
  expect(calls).toEqual([]);
});
it('keeps the listener blind, reuses unchanged audio and invalidates checks when a premise changes', async () => {
  const { input, result } = await fixture();
  const draft = structuredClone(result.initial.output);
  draft.steps[0]!.body = 'Only in the handout.';
  const calls: string[] = [];
  const inspect: typeof model = async (arg) => {
    calls.push(arg.purpose);
    if (arg.purpose === 'lesson.listen') {
      expect(arg.messages[0]!.content).not.toContain('Only in the handout.');
      expect(arg.messages[0]!.content).toContain(draft.steps[0]!.narration);
    }
    if (arg.purpose === 'lesson.challenge') {
      const packet = JSON.parse(arg.messages[0]!.content);
      const ids = packet.lines.map((l: { id: string }) => l.id);
      expect(ids).toEqual(
        expect.arrayContaining(['title', 'step-1.title', 'step-1.diagram', 'objective-1']),
      );
      expect(packet.steps[0].claimLines).toContain(ids.indexOf('step-1.diagram') + 1);
    }
    return model(arg);
  };
  const check = (previous?: Awaited<ReturnType<typeof checkClaims>>) =>
    checkClaims(input.materials, draft, result.plan?.output, ctx, undefined, inspect, previous);
  const first = await check();
  expect(calls).toEqual(['lesson.listen', 'lesson.challenge']);
  calls.length = 0;
  const next = await check(first);
  expect(calls).toEqual([]);
  draft.steps[0]!.body += ' changed';
  const changed = await check(next);
  expect(calls).toEqual(['lesson.challenge']);
  calls.length = 0;
  input.materials.criteria.push('different scope');
  const reshaped = await check(changed);
  expect(calls).toEqual(['lesson.challenge']);
  calls.length = 0;
  draft.steps[0]!.narration += '再想一想。';
  await check(reshaped);
  expect(calls).toEqual(['lesson.listen', 'lesson.challenge']);
});
it('keeps an independently discovered counterexample even if the whole reviewer passed', async () => {
  const { input, result } = await fixture();
  const draft = result.initial.output;
  const proof = await checkClaims(
    input.materials,
    draft,
    result.plan?.output,
    ctx,
    undefined,
    model,
  );
  const fact = {
    line: 1,
    problem: 'unsupported' as const,
    reason: 'The same observation can have two causes.',
    repair: 'Remove the unique attribution.',
  };
  const merged = mergeClaims(result.audit, { ...proof, problems: [fact] }, draft);
  expect(merged.output.edits).toHaveLength(1);
  expect(merged.output.edits[0]).toMatchObject({ severity: 'critical', field: 'step-1.narration' });
  expect(draft.steps[0]!.narration).toContain(merged.output.edits[0]!.quote);
  expect(result.audit.output.edits).toEqual([]);
});

it('resumes just the missing branch and discards a stale proof, even for the same draft id', async () => {
  const { input } = await fixture();
  const calls: string[] = [];
  let interrupted = false;
  const inspect: typeof model = async (arg) => {
    calls.push(arg.purpose);
    if (arg.purpose === 'lesson.challenge' && !interrupted) {
      interrupted = true;
      throw new Error('interrupted challenge');
    }
    return model(arg);
  };
  const save = vi.fn<NonNullable<Parameters<typeof runLesson>[5]>>(async () => {});
  const snapshot = () =>
    lessonProgressSchema.parse(JSON.parse(JSON.stringify(save.mock.lastCall![1])));
  const run = (state?: ReturnType<typeof snapshot>) =>
    runLesson(input, ctx, undefined, inspect, state, save, [], undefined, true, false, false, true);
  await expect(run()).rejects.toThrow('interrupted challenge');
  const partial = snapshot();
  expect(partial.pendingVerification?.whole).toBeDefined();
  expect(partial.pendingVerification?.listening).toBeDefined();
  expect(partial.audit).toBeUndefined();
  calls.length = 0;
  await run(partial);
  expect(
    calls.filter((c) => ['lesson.audit', 'lesson.listen', 'lesson.challenge'].includes(c)),
  ).toEqual(['lesson.challenge']);
  const published = snapshot();
  published.initial.output.steps[0]!.narration += ' 条件变了。';
  calls.length = 0;
  await run(published);
  expect(calls).toContain('lesson.listen');
  expect(calls).toContain('lesson.audit');
  calls.length = 0;
  input.materials.criteria[0] += ' (different input)';
  await run(partial);
  expect(calls).toContain('lesson.plan');
  expect(calls).toContain('lesson.audit');
});

it('blocks a disputed diagram label even if an optional distractor repeats it verbatim', async () => {
  const { input, result } = await fixture();
  const draft = structuredClone(result.initial.output);
  const diagram = draft.steps[0]!.diagram;
  if (diagram?.kind !== 'flow') throw new Error('Expected a flow diagram');
  const label = '收到"确定"即完成';
  diagram.nodes[0]!.label = label;
  draft.practice = [
    {
      kind: 'single_choice',
      prompt: '记录只显示收到回复，可以断定已经完成吗？',
      answer: '不能',
      options: [label, '不能'],
      explanation: '还没有完成记录。',
    },
  ];
  const inspect: typeof model = async (arg) => {
    if (arg.purpose === 'lesson.patch' || arg.purpose === 'lesson.revise')
      throw new Error('Required a teaching revision');
    const response = await model(arg);
    if (arg.purpose === 'lesson.generate') response.output = arg.schema.parse(draft);
    if (arg.purpose === 'lesson.challenge') {
      const { lines }: { lines: { id: string; line: number; text: string }[] } = JSON.parse(
        arg.messages[0]!.content,
      );
      const row = lines.find((l) => l.id === 'step-1.diagram/1')!;
      expect(row.text).toBe(label);
      if (!response.output || typeof response.output !== 'object') throw new Error('Missing proof');
      response.output = arg.schema.parse({
        ...response.output,
        problems: [
          {
            line: row.line,
            problem: 'unsupported',
            reason: '回复只能证明收到。',
            repair: '把图中的状态改为已收到。',
          },
        ],
      });
    }
    return response;
  };
  await expect(
    runLesson(
      input,
      ctx,
      undefined,
      inspect,
      undefined,
      undefined,
      [],
      undefined,
      true,
      false,
      false,
      true,
    ),
  ).rejects.toThrow('Required a teaching revision');
});

it('never treats a missing shadow branch as approval and resumes only the outstanding contract', async () => {
  const { input } = await fixture();
  const save = vi.fn<NonNullable<Parameters<typeof runLesson>[5]>>(async () => {});
  let interrupted = true;
  const events: string[] = [];
  const trace: typeof model = async (arg) => {
    events.push(arg.prompt.id);
    if (interrupted && arg.prompt.id.endsWith('.grouped')) {
      interrupted = false;
      throw new Error('interrupted contract');
    }
    return model(arg);
  };
  const run = (state?: ReturnType<typeof lessonProgressSchema.parse>) =>
    runLesson(
      input,
      ctx,
      undefined,
      trace,
      state,
      save,
      [],
      undefined,
      true,
      false,
      false,
      true,
      'grouped',
    );
  await expect(run()).rejects.toThrow('interrupted contract');
  const partial = lessonProgressSchema.parse(JSON.parse(JSON.stringify(save.mock.lastCall![1])));
  expect(partial.pendingVerification?.whole).toBeDefined();
  expect(partial.pendingVerification?.proof).toBeDefined();
  expect(partial.audit).toBeUndefined();
  events.length = 0;
  const result = await run(partial);
  expect(events).toHaveLength(1);
  expect(events[0]).toMatch(/\.grouped$/u);
  expect(result.finalAudit.comparison?.other.call.promptRef).toContain('.grouped@');
  const completed = lessonProgressSchema.parse(JSON.parse(JSON.stringify(save.mock.lastCall![1])));
  events.length = 0;
  await run(completed);
  expect(events).toHaveLength(0);
});

it('holds a disputed teaching passage and its dependent narration and question together', async () => {
  const { input, result } = await fixture();
  const draft = structuredClone(result.initial.output);
  draft.practice.push({
    kind: 'short_answer',
    prompt: '哪些结论尚未确定？',
    answer: '还有条件没有确认。',
    explanation: '需核实。',
  });
  let affected: number[] = [];
  const inspect: typeof model = async (arg) => {
    if (arg.purpose === 'lesson.challenge') {
      const { lines } = JSON.parse(arg.messages[0]!.content) as {
        lines: { id: string; line: number }[];
      };
      affected = ['step-1.body/1', 'question-1.answer'].map(
        (id) => lines.find((l) => l.id === id)!.line,
      );
    }
    return model(arg);
  };
  const proof = await checkClaims(
    input.materials,
    draft,
    result.plan!.output,
    ctx,
    undefined,
    inspect,
  );
  const review = mergeClaims(
    result.audit,
    {
      ...proof,
      problems: [
        {
          line: 1,
          affected,
          problem: 'lost_condition',
          reason: '改变范围会得出相反的结论。',
          repair: '限定当前范围。',
        },
      ],
    },
    draft,
  );
  expect(review.output.edits.map((e) => e.field)).toEqual([
    'step-1.narration',
    'step-1.body',
    'question-1.answer',
  ]);
  expect(review.output.edits.every((e) => e.severity === 'critical')).toBe(true);
});

it('keeps an adverse second verdict and never counts a missing explanation as covered', async () => {
  const { result } = await fixture();
  const { compareReviews } = await import('./parallel-audit');
  const primary = result.audit;
  const other = structuredClone(primary);
  other.output.checks[0]!.task = null;
  other.output.edits = [
    { field: 'step-1.body', quote: '依据', instruction: '补上条件。', severity: 'critical' },
  ];
  const merged = compareReviews(primary, other);
  expect(merged.output.checks[0]?.task).toBeNull();
  expect(merged.output.edits).toEqual(other.output.edits);
  expect(primary.output.edits).toEqual([]);
});

it('can save fully reviewed teaching when only the optional question has run out of time', async () => {
  const { input, result } = await fixture();
  const draft = structuredClone(result.initial);
  draft.output.practice = [
    {
      kind: 'single_choice',
      prompt: '改变一个条件后，还能得出相同的结论吗？',
      options: ['能', '不能'],
      answer: '不能',
      explanation: '条件不同。',
    },
  ];
  const plan = structuredClone(result.plan!);
  plan.output.variation = {
    changedEvidence: '条件有变化。',
    differentDecision: '先检查适用范围。',
  };
  const state = { initial: draft, audit: result.audit, plan };
  const expired = AbortSignal.abort();
  const saved = await runLesson(
    input,
    ctx,
    undefined,
    model,
    state,
    undefined,
    [],
    undefined,
    false,
    false,
    false,
    false,
    'off',
    expired,
  );
  expect(saved.practiceOutcome).toBe('incomplete');
  expect(saved.content.practice).toEqual([]);
  expect(saved.content.steps).toEqual(result.content.steps);
  await expect(
    runLesson(
      input,
      ctx,
      expired,
      model,
      state,
      undefined,
      [],
      undefined,
      false,
      false,
      false,
      false,
      'off',
      expired,
    ),
  ).rejects.toMatchObject({ code: 'cancelled' });
});
