import { afterEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { DeepSeekTransport } from './deepseek';
import { createModelAdapter } from './model';
import type { CallRecord } from './types';

const metadata = { model: 'provider-model', system_fingerprint: 'fixture-fingerprint' };
afterEach(() => vi.useRealTimers());
const usage = {
  prompt_cache_hit_tokens: 10,
  prompt_cache_miss_tokens: 15,
  completion_tokens: 30,
  completion_tokens_details: { reasoning_tokens: 20 },
};
function setup(fetcher: typeof fetch) {
  const rows: CallRecord[] = [];
  const model = createModelAdapter(
    new DeepSeekTransport(
      { apiKey: 'local-test-only', baseURL: 'https://model.example.test' },
      fetcher,
    ),
    'deepseek-flash',
  );
  const input = {
    purpose: 'smoke.json' as const,
    prompt: { id: 'unit', version: '1', template: 'Check the connection.' },
    messages: [{ role: 'user' as const, content: 'Confirm the flag.' }],
    schema: z.strictObject({ ok: z.boolean() }),
    example: { ok: true },
    ctx: {
      evalRunId: 'unit',
      recordCall(row: CallRecord) {
        rows.push(row);
      },
    },
  };
  return { input, rows, model };
}

it('uses the SDK chat endpoint, validates JSON, and charges even a truncated attempt', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-20T09:00:00Z'));
  const requests: unknown[] = [];
  const fetcher: typeof fetch = async (url, init) => {
    const request = new Request(url, init);
    expect(request.url).toBe('https://model.example.test/chat/completions');
    requests.push(await request.json());
    return Response.json({
      ...metadata,
      usage,
      choices: [
        {
          message: { content: '{"ok":true}', reasoning_content: 'private-reasoning' },
          finish_reason: requests.length === 1 ? 'length' : 'stop',
        },
      ],
    });
  };
  const { input, model, rows } = setup(fetcher);
  const result = await model.generateStructured(input);
  expect(result).toMatchObject({
    output: { ok: true },
    responseModel: metadata.model,
    systemFingerprint: metadata.system_fingerprint,
    usage: {
      cacheHitInputTokens: 10,
      cacheMissInputTokens: 15,
      outputTokens: 30,
      reasoningTokens: 20,
    },
    attempt: 2,
  });
  expect(requests[0]).toMatchObject({
    thinking: { type: 'enabled' },
    reasoning_effort: 'low',
    max_tokens: 512,
    model: 'deepseek-flash',
    stream: false,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: expect.stringContaining('Example JSON output:') },
      { role: 'user', content: 'Confirm the flag.' },
    ],
  });
  expect(requests[0]).not.toHaveProperty('temperature');
  expect(rows.map((row) => row.status)).toEqual(['failed', 'succeeded']);
  expect(rows[0]?.costUsd).toBeGreaterThan(0);
  expect(rows[1]?.costUsd).toBeGreaterThan(0);
  expect(JSON.stringify(rows)).not.toContain('private-reasoning');
});

it('streams only answer deltas and reads billing data from the final choice-free chunk', async () => {
  const frames = [
    {
      ...metadata,
      choices: [{ delta: { reasoning_content: 'private-stream-reasoning' }, finish_reason: null }],
    },
    { ...metadata, choices: [{ delta: { content: '你' }, finish_reason: null }] },
    { ...metadata, choices: [{ delta: { content: '好' }, finish_reason: 'stop' }] },
    { ...metadata, usage, choices: [] },
  ];
  const fetcher: typeof fetch = async (url, init) => {
    const request = new Request(url, init);
    const payload = await request.json();
    expect(payload).toMatchObject({
      thinking: { type: 'disabled' },
      max_tokens: 8192,
      stream: true,
      stream_options: { include_usage: true },
      response_format: { type: 'text' },
    });
    expect(payload).not.toHaveProperty('reasoning_effort');
    expect(payload).not.toHaveProperty('temperature');
    const body =
      frames.map((frame) => 'data: ' + JSON.stringify(frame) + '\n\n').join('') +
      'data: [DONE]\n\n';
    return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
  };
  const { input, model, rows } = setup(fetcher);
  const reader = model.streamChat({ ...input, purpose: 'tutor.chat' }).getReader();
  expect((await reader.read()).value).toBe('你');
  expect((await reader.read()).value).toBe('好');
  expect((await reader.read()).done).toBe(true);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    finishReason: 'stop',
    status: 'succeeded',
    systemFingerprint: metadata.system_fingerprint,
    cacheHitInputTokens: 10,
    cacheMissInputTokens: 15,
    outputTokens: 30,
    reasoningTokens: 20,
    params: { thinking: 'disabled', maxTokens: 8192, responseFormat: 'text' },
  });
  expect('reasoningEffort' in rows[0]!.params).toBe(false);
  expect(JSON.stringify(rows)).not.toContain('private-stream-reasoning');
});

it('omits reasoning_effort and sends thinking.type=disabled for fast structured interactive calls', async () => {
  const requests: unknown[] = [];
  const fetcher: typeof fetch = async (url, init) => {
    const request = new Request(url, init);
    requests.push(await request.json());
    return Response.json({
      ...metadata,
      usage: {
        prompt_cache_hit_tokens: 5,
        prompt_cache_miss_tokens: 12,
        completion_tokens: 18,
      },
      choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }],
    });
  };
  const { input, model, rows } = setup(fetcher);
  const result = await model.generateStructured({ ...input, purpose: 'interview.question' });
  expect(result.output).toEqual({ ok: true });
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({
    thinking: { type: 'disabled' },
    max_tokens: 4096,
    model: 'deepseek-flash',
    stream: false,
    response_format: { type: 'json_object' },
  });
  expect(requests[0]).not.toHaveProperty('reasoning_effort');
  expect(requests[0]).not.toHaveProperty('temperature');
  expect(rows).toHaveLength(1);
  expect(rows[0]?.params).toEqual({
    thinking: 'disabled',
    maxTokens: 4096,
    responseFormat: 'json_object',
  });
  expect('reasoningEffort' in rows[0]!.params).toBe(false);
});

it('keeps missing usage and fingerprints unknown', async () => {
  const { input, rows, model } = setup(async () =>
    Response.json({
      model: 'example',
      usage: { completion_tokens: 5 },
      choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }],
    }),
  );
  const result = await model.generateStructured(input);
  expect(result.costUsd).toBeNull();
  expect(rows[0]).toMatchObject({
    systemFingerprint: null,
    cacheHitInputTokens: null,
    outputTokens: 5,
    reasoningTokens: null,
  });
});

it('keeps HTTP errors private and disables SDK retries', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation(async () =>
      Response.json({ error: { message: 'private-error-sentinel' } }, { status: 503 }),
    );
  const { input, rows, model } = setup(fetcher);
  await expect(model.generateStructured(input)).rejects.toMatchObject({
    code: 'provider_error',
    httpStatus: 503,
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(rows[0]).toMatchObject({
    providerStatus: 503,
    errorCode: 'provider_error',
    providerErrorType: 'api',
    costUsd: null,
  });
  expect(JSON.stringify(rows)).not.toContain('private-error-sentinel');
});

it('records an identifier for connection, timeout and API failures without their messages', async () => {
  const reset = new TypeError('fetch failed private-error-sentinel', {
    cause: { code: 'ECONNRESET', message: 'private-error-sentinel' },
  });
  const fetcher = vi
    .fn<typeof fetch>()
    .mockRejectedValueOnce(reset)
    .mockRejectedValueOnce(new Error('request timed out private-error-sentinel'))
    .mockResolvedValueOnce(
      Response.json(
        { error: { message: 'private-error-sentinel', type: 'server_error' } },
        { status: 503 },
      ),
    )
    .mockResolvedValueOnce(
      Response.json(
        { error: { message: 'private', type: 'private-error-sentinel' } },
        { status: 500 },
      ),
    );
  const { input, rows, model } = setup(fetcher);
  for (let i = 0; i < 4; i++)
    await expect(model.generateStructured(input)).rejects.toMatchObject({
      code: 'provider_error',
    });
  expect(rows.map((row) => [row.providerStatus, row.providerErrorType])).toEqual([
    [null, 'connection.ECONNRESET'],
    [null, 'timeout'],
    [503, 'api.server_error'],
    [500, 'api'],
  ]);
  expect(JSON.stringify(rows)).not.toContain('private-error-sentinel');
});

it.each([401, 402, 403])(
  'stops new requests only for the rejected credential (%s) before persisting the failure',
  async (status) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ error: { message: 'private-sentinel' } }, { status }))
      .mockImplementation(async () =>
        Response.json({
          ...metadata,
          choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }],
        }),
      );
    const model = (apiKey: string) =>
      createModelAdapter(
        async () =>
          new DeepSeekTransport({ apiKey, baseURL: 'https://model.example.test' }, fetcher),
        'deepseek-flash',
      );
    const { input, rows } = setup(fetcher);
    const key = 'private-fixture-' + status;
    const saving = Promise.withResolvers<void>();
    const saved = Promise.withResolvers<void>();
    const first = model(key).generateStructured({
      ...input,
      ctx: {
        ...input.ctx,
        recordCall: async (row) => {
          input.ctx.recordCall(row);
          saving.resolve();
          await saved.promise;
        },
      },
    });
    await saving.promise;
    try {
      await expect(model(key).generateStructured(input)).rejects.toMatchObject({
        httpStatus: status,
      });
      await expect(
        model(key)
          .streamChat({ ...input, purpose: 'tutor.chat' })
          .getReader()
          .read(),
      ).rejects.toMatchObject({ httpStatus: status });
      expect(fetcher).toHaveBeenCalledTimes(1);
      await expect(model('another-key').generateStructured(input)).resolves.toMatchObject({
        output: { ok: true },
      });
      vi.setSystemTime(Date.now() + 61_000);
      await expect(model(key).generateStructured(input)).resolves.toMatchObject({
        output: { ok: true },
      });
      expect(fetcher).toHaveBeenCalledTimes(3);
      expect(rows.map((row) => row.providerStatus)).toEqual([status, null, null]);
      expect(JSON.stringify(rows)).not.toContain('private-');
    } finally {
      saved.resolve();
      await expect(first).rejects.toMatchObject({ httpStatus: status });
    }
  },
);
