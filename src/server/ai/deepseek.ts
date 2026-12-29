import OpenAI from 'openai';
import { credentialCircuit } from './credential-circuit';
import { z } from 'zod';
import {
  errorCauseCode,
  errorIdentifier,
  ModelCallError,
  providerErrorType,
  type ModelFrame,
  type ModelRequest,
  type ModelTransport,
} from './types';

const count = z.int().nonnegative().nullish();
const wireUsage = z
  .object({
    prompt_cache_hit_tokens: count,
    prompt_cache_miss_tokens: count,
    completion_tokens: count,
    completion_tokens_details: z.object({ reasoning_tokens: count }).nullish(),
  })
  .transform((value) => ({
    cacheHitInputTokens: value.prompt_cache_hit_tokens ?? null,
    cacheMissInputTokens: value.prompt_cache_miss_tokens ?? null,
    outputTokens: value.completion_tokens ?? null,
    reasoningTokens: value.completion_tokens_details?.reasoning_tokens ?? null,
  }));

const envelope = z.object({
  model: z.string().min(1),
  system_fingerprint: z.string().nullish(),
  usage: wireUsage.nullish(),
});
const textPart = z.object({ content: z.string().nullish() });
const completion = envelope.extend({
  choices: z.array(z.object({ message: textPart, finish_reason: z.string() })).min(1),
});
const chunk = envelope.extend({
  choices: z.array(z.object({ delta: textPart, finish_reason: z.string().nullish() })),
});

function metadata(value: z.output<typeof envelope>): ModelFrame {
  return {
    responseModel: value.model,
    systemFingerprint: value.system_fingerprint,
    usage: value.usage ?? undefined,
  };
}

function body(request: ModelRequest) {
  return {
    model: request.model,
    messages: [{ role: 'system' as const, content: request.system }, ...request.messages],
    thinking: { type: request.params.thinking },
    ...(request.params.thinking === 'enabled' && request.params.reasoningEffort !== undefined
      ? { reasoning_effort: request.params.reasoningEffort }
      : {}),
    ...('maxTokens' in request.params ? { max_tokens: request.params.maxTokens } : {}),
    response_format: { type: request.params.responseFormat },
  };
}

/** SDK classes do not set `name`, so map them here to identifiers that survive into call records. */
function providerFailure(error: unknown) {
  if (error instanceof ModelCallError || error instanceof OpenAI.APIUserAbortError) return error;
  if (error instanceof OpenAI.APIConnectionTimeoutError)
    return new ModelCallError('provider_error', null, 'timeout');
  if (error instanceof OpenAI.APIConnectionError)
    return new ModelCallError(
      'provider_error',
      null,
      providerErrorType('connection', errorCauseCode(error.cause)),
    );
  if (error instanceof OpenAI.APIError)
    return new ModelCallError(
      'provider_error',
      error.status ?? null,
      providerErrorType('api', errorIdentifier(error.type) ?? errorIdentifier(error.code)),
    );
  return error;
}

export class DeepSeekTransport implements ModelTransport {
  readonly provider = 'deepseek';
  private readonly client: OpenAI;
  private readonly circuit: ReturnType<typeof credentialCircuit>;

  credentialFailure() {
    return this.circuit.failure();
  }

  private asFailure(cause: unknown) {
    const error = providerFailure(cause);
    this.circuit.reject(error);
    return error;
  }

  constructor(settings: { apiKey?: string; baseURL: string }, fetcher?: typeof fetch) {
    if (!settings.apiKey) throw new Error('DEEPSEEK_API_KEY is required for DeepSeek.');
    this.circuit = credentialCircuit(settings.baseURL, settings.apiKey);
    this.client = new OpenAI({
      ...settings,
      organization: null,
      project: null,
      fetch: fetcher,
      maxRetries: 0,
      timeout: 120_000,
      logLevel: 'off',
      fetchOptions: { redirect: 'error' },
    });
  }

  async complete(request: ModelRequest, signal?: AbortSignal): Promise<ModelFrame> {
    const verified =
      request.purpose === 'account.verify_key' ? this.circuit.startVerification() : undefined;
    const raw = await this.client.chat.completions
      .create(
        { ...body(request), stream: false },
        request.purpose.startsWith('lesson.') ? { signal, timeout: 300_000 } : { signal },
      )
      .catch((error: unknown) => {
        throw this.asFailure(error);
      });
    const value = completion.safeParse(raw);
    if (!value.success) throw new ModelCallError('invalid_response');
    verified?.();
    const choice = value.data.choices[0];
    return {
      ...metadata(value.data),
      content: choice?.message.content,
      finishReason: choice?.finish_reason,
    };
  }

  async *stream(request: ModelRequest, signal: AbortSignal): AsyncIterable<ModelFrame> {
    try {
      const chunks = await this.client.chat.completions.create(
        {
          ...body(request),
          stream: true,
          stream_options: { include_usage: true },
        },
        { signal },
      );
      for await (const raw of chunks) {
        const value = chunk.safeParse(raw);
        if (!value.success) throw new ModelCallError('invalid_response');
        const choice = value.data.choices[0];
        yield {
          ...metadata(value.data),
          content: choice?.delta.content,
          finishReason: choice?.finish_reason,
        };
      }
    } catch (error) {
      throw this.asFailure(error);
    }
  }
}
