import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { generationConfig } from './config';
import { FakeLLM, type FakeScripts } from './fake';
import { createModelAdapter } from './model';
import { preparePrompt, prepareStructuredPrompt } from './prompt';
import type { CallRecord } from './types';

it('reports only safe interview issue categories, even for model-supplied keys', async () => {
  const { model, input } = setup({
    'interview.question': [
      { content: '{"private-user-content":"secret"}' },
      { content: '{"ready":true}' },
    ],
  });
  const issues: string[] = [];
  await model.generateStructured({
    ...input,
    purpose: 'interview.question',
    ctx: { ...input.ctx, onInterviewIssue: (kind: string) => issues.push(kind) },
  });
  expect(issues).toEqual(['shape']);
});

const prompt = { id: 'unit.ready', version: '1', template: 'Return the requested state.' };
const schema = z.strictObject({ ready: z.boolean() });
const example = { ready: true };
const purpose = 'review.generate' as const;
function setup(scripts: FakeScripts = {}) {
  const rows: CallRecord[] = [];
  const model = createModelAdapter(new FakeLLM(scripts), 'deepseek-flash');
  const ctx = {
    evalRunId: 'local-test',
    recordCall: (row: CallRecord) => {
      rows.push(row);
    },
  };
  const input = {
    schema,
    example,
    prompt,
    purpose,
    ctx,
    messages: [{ role: 'user' as const, content: 'private-input-sentinel' }],
  };
  return { rows, model, ctx, input };
}

describe('structured output', () => {
  it('rejects a fallback to offline output before sending or recording a lesson request', async () => {
    const { rows, input } = setup();
    const fake = new FakeLLM();
    const complete = vi.spyOn(fake, 'complete');
    const model = createModelAdapter(fake, 'deepseek-flash');
    await expect(
      model.generateStructured({
        ...input,
        purpose: 'lesson.plan',
        ctx: { ...input.ctx, expectedLessonProvider: 'deepseek' },
      }),
    ).rejects.toMatchObject({ code: 'lesson_provider_changed' });
    expect(complete).not.toHaveBeenCalled();
    expect(rows).toHaveLength(0);
  });
  it('blocks a switch to a paid provider on the schema retry and records only the first attempt', async () => {
    const { rows, input } = setup();
    const first = new FakeLLM({ 'lesson.generate': [{ content: '{' }] });
    const changed = { provider: 'deepseek' as const, complete: vi.fn(), stream: vi.fn() };
    const resolve = vi.fn().mockResolvedValueOnce(first).mockResolvedValue(changed);
    const model = createModelAdapter(resolve, 'deepseek-flash');
    await expect(
      model.generateStructured({
        ...input,
        purpose: 'lesson.generate',
        ctx: { ...input.ctx, expectedLessonProvider: 'fake' },
      }),
    ).rejects.toMatchObject({ code: 'lesson_provider_changed' });
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(changed.complete).not.toHaveBeenCalled();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ provider: 'fake', errorCode: 'invalid_json' });
  });
  it('returns validated data and records only version and usage metadata', async () => {
    const { rows, model, input } = setup();
    const result = await model.generateStructured(input);
    expect(result).toMatchObject({
      output: example,
      requestedModel: 'deepseek-flash',
      responseModel: 'fake',
      costUsd: 0,
      attempt: 1,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      status: 'succeeded',
      provider: 'fake',
      evalRunId: 'local-test',
      errorCode: null,
      promptRef: result.promptRef,
      purpose,
      calledAt: expect.any(Date),
      params: { thinking: 'enabled', responseFormat: 'json_object', reasoningEffort: 'high' },
    });
    expect(JSON.stringify(rows)).not.toContain('private-input-sentinel');
  });

  it.each([
    ['empty_content', { content: '   ' }],
    ['truncated', { content: '{"ready":true}', finishReason: 'length' }],
    ['invalid_json', { content: '{bad' }],
    ['invalid_schema', { content: '{"ready":"yes"}' }],
  ] as const)('records %s and retries exactly once', async (code, first) => {
    const { rows, model, input } = setup({ [purpose]: [first, { content: '{"ready":false}' }] });
    const beforeCall = vi.fn();
    const result = await model.generateStructured({ ...input, ctx: { ...input.ctx, beforeCall } });
    expect(result.output).toEqual({ ready: false });
    expect(rows.map((row) => [row.attempt, row.status, row.errorCode])).toEqual([
      [1, 'failed', code],
      [2, 'succeeded', null],
    ]);
    expect(new Set(rows.map((row) => row.invocationId)).size).toBe(1);
    expect(new Set(rows.map((row) => row.promptRef)).size).toBe(1);
    expect(beforeCall).toHaveBeenCalledTimes(2);
  });

  it('requires a top-level JSON object even with a permissive caller schema', async () => {
    const { model, rows, input } = setup({
      [purpose]: [{ content: '[]' }, { content: '{"ready":true}' }],
    });
    const result = await model.generateStructured({ ...input, schema: z.unknown() });
    expect(result.output).toEqual({ ready: true });
    expect(rows[0]?.errorCode).toBe('invalid_schema');
  });
  it('throws after the second invalid answer and logs both attempts', async () => {
    const { model, rows, input } = setup({ [purpose]: [{ content: '{}' }, { content: '{}' }] });
    await expect(model.generateStructured(input)).rejects.toMatchObject({ code: 'invalid_schema' });
    expect(rows.map((row) => row.status)).toEqual(['failed', 'failed']);
  });
  it('avoids repeating provider failures or making a call denied by the quota hook', async () => {
    const { model, rows, input } = setup({ [purpose]: [{ fail: true }] });
    await expect(model.generateStructured(input)).rejects.toMatchObject({ code: 'provider_error' });
    await expect(
      model.generateStructured({
        ...input,
        ctx: {
          ...input.ctx,
          beforeCall: () => {
            throw new Error('quota reached');
          },
        },
      }),
    ).rejects.toThrow('quota reached');
    expect(rows).toHaveLength(1);
  });
  it('does not repeat a paid request when writing the call record fails', async () => {
    const { model, input } = setup();
    const recordCall = vi.fn().mockRejectedValue(new Error('record unavailable'));
    await expect(
      model.generateStructured({ ...input, ctx: { ...input.ctx, recordCall } }),
    ).rejects.toThrow('record unavailable');
    expect(recordCall).toHaveBeenCalledTimes(1);
  });

  it('hashes normalized static instructions including the schema and example', async () => {
    const a = preparePrompt({ ...prompt, template: 'a\r\nb' });
    expect(a.promptRef).toBe(preparePrompt({ ...prompt, template: 'a\nb' }).promptRef);
    expect(preparePrompt({ ...prompt, template: 'changed' }).promptRef).not.toBe(a.promptRef);
    const ref = prepareStructuredPrompt(prompt, schema, example).promptRef;
    expect(ref).toMatch(/^unit\.ready@1#[0-9a-f]{8}$/);
    expect(prepareStructuredPrompt(prompt, schema, { ready: false }).promptRef).not.toBe(ref);
    expect(
      prepareStructuredPrompt(
        prompt,
        z.object({ ready: z.literal(true) }),
        example as { ready: true },
      ).promptRef,
    ).not.toBe(ref);
    const { model, input } = setup();
    const changedUser = await model.generateStructured({
      ...input,
      messages: [{ role: 'user', content: 'different' }],
    });
    expect(changedUser.promptRef).toBe(ref);
    expect(generationConfig['review.direct_baseline']).toEqual(generationConfig['review.generate']);
    expect(generationConfig['review.verify']).toEqual(generationConfig['review.generate']);
  });
});

describe('lesson schema retries', () => {
  const lesson = z.strictObject({
    steps: z.array(z.strictObject({ title: z.string().max(8) })),
  });
  const good = { steps: [{ title: 'Explain' }] };
  const rejected = { steps: [{ title: 'private-model-output', 'unknown-private-field': 1 }] };

  function trial(
    purpose:
      | 'lesson.generate'
      | 'lesson.revise'
      | 'lesson.audit'
      | 'lesson.opening'
      | 'lesson.audit_opening'
      | 'review.direct_baseline',
    firstReply = JSON.stringify(rejected),
  ) {
    const { rows, ctx, input } = setup();
    const fake = new FakeLLM({
      [purpose]: [{ content: firstReply }, { content: JSON.stringify(good) }],
    });
    const spy = vi.spyOn(fake, 'complete');
    const run = createModelAdapter(fake, 'deepseek-flash').generateStructured({
      ...input,
      ctx,
      purpose,
      schema: lesson,
      example: good,
    });
    return { rows, spy, run };
  }

  it.each([
    'lesson.generate',
    'lesson.revise',
    'lesson.audit',
    'lesson.opening',
    'lesson.audit_opening',
  ] as const)(
    'gives %s one traceable full-object retry with safe field-level constraints',
    async (purpose) => {
      const { rows, spy, run } = trial(purpose);
      const result = await run;
      const [first, retry] = spy.mock.calls.map(([request]) => request);
      expect(result.output).toEqual(good);
      expect(spy).toHaveBeenCalledTimes(2);
      if (!first || !retry) throw new Error('Expected two attempts');
      expect(retry).toMatchObject({ model: first.model, purpose, params: first.params });
      expect(retry.messages.slice(0, -1)).toEqual(first.messages);
      expect(retry.system).toContain('完整 JSON 对象');
      const diagnostics = retry.messages.at(-1)?.content;
      expect(diagnostics).toContain('$.steps[0].title');
      expect(diagnostics).toContain('8');
      expect(diagnostics).not.toMatch(/private|unknown-private-field/);
      expect(JSON.stringify(rows)).not.toMatch(/private|\$\.steps/);
      expect(rows[0]?.promptRef).toBe(prepareStructuredPrompt(prompt, lesson, good).promptRef);
      expect(rows[1]?.promptRef).toBe(result.promptRef);
      expect(rows[1]?.promptRef).not.toBe(rows[0]?.promptRef);
      expect(rows[1]?.invocationId).toBe(rows[0]?.invocationId);
    },
  );

  it.each([
    ['review.direct_baseline', JSON.stringify(rejected)],
    ['lesson.audit', '{broken-json'],
    ['lesson.generate', '{broken-json'],
  ] as const)('leaves ordinary retries for %s unchanged', async (purpose, firstReply) => {
    const { rows, spy, run } = trial(purpose, firstReply);
    await run;
    const [first, retry] = spy.mock.calls.map(([request]) => request);
    expect(retry).toEqual(first);
    expect(rows[1]?.promptRef).toBe(rows[0]?.promptRef);
  });

  it('retries trusted lesson refinements once without propagating arbitrary issues or raw output', async () => {
    const rule = 'Cite only supplied passages by number.';
    const checkedLesson = lesson.superRefine((draft, ctx) => {
      const title = draft.steps[0]?.title;
      if (title === 'Explain') return;
      ctx.addIssue({ code: 'custom', path: ['steps'], message: rule });
      ctx.addIssue({ code: 'custom', path: ['steps', title ?? ''], message: 'Raw: ' + title });
    });
    const { input, rows } = setup();
    const content = JSON.stringify({ steps: [{ title: 'secret' }] });
    const fake = new FakeLLM({ 'lesson.generate': [{ content }, { content }] });
    const spy = vi.spyOn(fake, 'complete');
    const model = createModelAdapter(fake, 'deepseek-flash');
    await expect(
      model.generateStructured({
        ...input,
        purpose: 'lesson.generate',
        schema: checkedLesson,
        example: good,
      }),
    ).rejects.toMatchObject({ code: 'invalid_schema' });
    expect(spy).toHaveBeenCalledTimes(2);
    const diagnostics = spy.mock.calls.at(1)?.[0].messages.at(-1)?.content;
    expect(diagnostics).toContain('$.steps');
    expect(diagnostics).toContain(rule);
    expect(diagnostics).not.toMatch(/secret|Raw: /);
    expect(rows.map((row) => row.errorCode)).toEqual(['invalid_schema', 'invalid_schema']);
    expect(JSON.stringify(rows)).not.toMatch(/secret|Cite only|private-input/);
  });
});

describe('stream lifecycle', () => {
  it('checks a pinned provider before the stream starts', async () => {
    const { rows, input } = setup();
    const fake = new FakeLLM();
    const stream = vi.spyOn(fake, 'stream');
    const model = createModelAdapter(fake, 'deepseek-flash');
    const reader = model
      .streamChat({
        ...input,
        purpose: 'tutor.chat',
        ctx: { ...input.ctx, expectedLessonProvider: 'deepseek' },
      })
      .getReader();
    await expect(reader.read()).rejects.toMatchObject({ code: 'lesson_provider_changed' });
    expect(stream).not.toHaveBeenCalled();
    expect(rows).toHaveLength(0);
  });
  it('reports a truncated stream after delivering text once and does not replay it', async () => {
    const { model, rows, input } = setup({
      'tutor.chat': [{ chunks: [{ content: 'first' }, { finishReason: 'length' }] }],
    });
    const reader = model.streamChat({ ...input, purpose: 'tutor.chat' }).getReader();
    expect(await reader.read()).toEqual({ value: 'first', done: false });
    await expect(reader.read()).rejects.toMatchObject({ code: 'truncated' });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'failed', errorCode: 'truncated' });
  });
  it('rejects a disconnected or blank stream', async () => {
    for (const [chunks, code] of [
      [[{ content: 'text' }], 'unexpected_finish'],
      [[{ content: ' ', finishReason: 'stop' }], 'empty_content'],
    ] as const) {
      const { model, rows, input } = setup({ 'tutor.chat': [{ chunks }] });
      const reader = model.streamChat({ ...input, purpose: 'tutor.chat' }).getReader();
      await reader.read();
      await expect(reader.read()).rejects.toMatchObject({ code });
      expect(rows[0]?.status).toBe('failed');
    }
  });
  it('records reader cancellation and external abort even when reading has paused', async () => {
    for (const abortExternally of [true, false]) {
      const { model, rows, input } = setup({
        'tutor.chat': [
          { chunks: [{ content: 'first' }, { content: 'second', finishReason: 'stop' }] },
        ],
      });
      const stop = new AbortController();
      const reader = model
        .streamChat({ ...input, purpose: 'tutor.chat', signal: stop.signal })
        .getReader();
      await reader.read();
      if (abortExternally) {
        stop.abort();
        await expect(reader.closed).rejects.toMatchObject({ code: 'cancelled' });
      } else await reader.cancel();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ status: 'cancelled', errorCode: 'cancelled' });
    }
  });
});

it('disables thinking for fast streamed classroom replies while preserving output room', async () => {
  const { generationParams } = await import('./config');
  const params = generationParams('tutor.chat', 'text');
  expect(params).toEqual({
    thinking: 'disabled',
    maxTokens: 8192,
    responseFormat: 'text',
  });
  expect('reasoningEffort' in params).toBe(false);
});

it('records disabled thinking metadata without reasoningEffort on fast interactive calls', async () => {
  const { rows, model, input } = setup();
  await model.generateStructured({ ...input, purpose: 'interview.follow_up' });
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    status: 'succeeded',
    purpose: 'interview.follow_up',
    params: { thinking: 'disabled', maxTokens: 2048, responseFormat: 'json_object' },
  });
  expect('reasoningEffort' in rows[0]!.params).toBe(false);
});

it('applies the same configured output budget to both review stages and the direct baseline', async () => {
  vi.stubEnv('DEEPSEEK_REVIEW_MAX_TOKENS', '8192');
  try {
    vi.resetModules();
    const { generationParams } = await import('./config');
    const generation = generationParams('review.generate', 'json_object');
    expect(generation).toMatchObject({ reasoningEffort: 'high', maxTokens: 8192 });
    expect(generationParams('review.verify', 'json_object')).toEqual(generation);
    expect(generationParams('review.direct_baseline', 'json_object')).toEqual(generation);
    expect(generationParams('interview.question', 'json_object').maxTokens).toBe(4096);
  } finally {
    vi.unstubAllEnvs();
    vi.resetModules();
  }
});
