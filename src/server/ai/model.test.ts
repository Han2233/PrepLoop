import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { generationConfig } from './config';
import { FakeLLM, type FakeScripts } from './fake';
import { createModelAdapter } from './model';
import { preparePrompt, prepareStructuredPrompt } from './prompt';
import type { CallRecord } from './types';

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

describe('stream lifecycle', () => {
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

it('applies the same configured output budget to both review stages and the direct baseline', async () => {
  vi.stubEnv('DEEPSEEK_REVIEW_MAX_TOKENS', '8192');
  try {
    vi.resetModules();
    const { generationParams } = await import('./config');
    const generation = generationParams('review.generate', 'json_object');
    expect(generation).toMatchObject({ reasoningEffort: 'high', maxTokens: 8192 });
    expect(generationParams('review.verify', 'json_object')).toEqual(generation);
    expect(generationParams('review.direct_baseline', 'json_object')).toEqual(generation);
    expect(generationParams('interview.question', 'json_object').maxTokens).toBe(2048);
  } finally {
    vi.unstubAllEnvs();
    vi.resetModules();
  }
});
