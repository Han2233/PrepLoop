import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import {
  callError,
  finishAttempt,
  newAttempt,
  observeFrame,
  type CallContext,
} from './call-record';
import { generationParams, type LlmPurpose } from './config';
import { preparePrompt, prepareStructuredPrompt, type ModelPrompt } from './prompt';
import { ModelCallError, type ChatMessage, type ModelRequest, type ModelTransport } from './types';

export interface ChatInput {
  purpose: LlmPurpose;
  prompt: ModelPrompt;
  messages: readonly ChatMessage[];
  ctx: CallContext;
  signal?: AbortSignal;
}
export interface StructuredInput<S extends z.ZodType> extends ChatInput {
  schema: S;
  example: z.input<S>;
  offlineOutput?: () => z.input<S>;
}

function requireComplete(reason: string | null, hasText: boolean) {
  if (reason === 'length') throw new ModelCallError('truncated');
  if (reason !== 'stop') throw new ModelCallError('unexpected_finish');
  if (!hasText) throw new ModelCallError('empty_content');
}

function parseOutput<S extends z.ZodType>(content: string, schema: S): z.output<S> {
  let json: unknown;
  try {
    json = JSON.parse(content);
  } catch {
    throw new ModelCallError('invalid_json');
  }
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    throw new ModelCallError('invalid_schema');
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new ModelCallError('invalid_schema');
  return parsed.data;
}

const retryable = new Set<ModelCallError['code']>([
  'empty_content',
  'truncated',
  'invalid_json',
  'invalid_schema',
]);

export function createModelAdapter(transport: ModelTransport, model: string) {
  async function generateStructured<S extends z.ZodType>(input: StructuredInput<S>) {
    const { purpose, prompt, messages, schema, example, ctx, signal } = input;
    const { system, promptRef } = prepareStructuredPrompt(prompt, schema, example);
    const request: ModelRequest = {
      purpose,
      model,
      system,
      messages,
      params: generationParams(purpose, 'json_object'),
      exampleJson: JSON.stringify(example),
      offlineOutput: input.offlineOutput,
    };
    const invocationId = randomUUID();
    for (let attempt = 1; ; attempt++) {
      if (signal?.aborted) throw new ModelCallError('cancelled');
      await ctx.beforeCall?.(purpose);
      if (signal?.aborted) throw new ModelCallError('cancelled');
      const row = newAttempt(transport.provider, request, promptRef, ctx, invocationId, attempt);
      let output: z.output<S>;
      try {
        const frame = await transport.complete(request, signal);
        observeFrame(row, frame);
        signal?.throwIfAborted();
        const content = frame.content ?? '';
        requireComplete(row.finishReason, Boolean(content.trim()));
        output = parseOutput(content, schema);
      } catch (cause) {
        const error = callError(cause, signal);
        await finishAttempt(ctx, row, error);
        if (attempt === 1 && retryable.has(error.code)) continue;
        throw error;
      }
      await finishAttempt(ctx, row);
      const { cacheHitInputTokens, cacheMissInputTokens, outputTokens, reasoningTokens } = row;
      return {
        output,
        usage: { cacheHitInputTokens, cacheMissInputTokens, outputTokens, reasoningTokens },
        costUsd: row.costUsd,
        latencyMs: row.latencyMs,
        requestedModel: row.requestedModel,
        responseModel: row.responseModel,
        systemFingerprint: row.systemFingerprint,
        promptRef,
        invocationId,
        attempt,
      };
    }
  }

  function streamChat(input: ChatInput): ReadableStream<string> {
    const { purpose, prompt, messages, ctx } = input;
    const { system, promptRef } = preparePrompt(prompt);
    const request: ModelRequest = {
      purpose,
      model,
      system,
      messages,
      params: generationParams(purpose, 'text'),
    };
    const stop = new AbortController();
    const signal = stop.signal;

    async function* tokens() {
      if (signal.aborted) throw new ModelCallError('cancelled');
      await ctx.beforeCall?.(purpose);
      if (signal.aborted) throw new ModelCallError('cancelled');
      const row = newAttempt(transport.provider, request, promptRef, ctx);
      let failure: ModelCallError | undefined = new ModelCallError('cancelled');
      let hasText = false;
      try {
        for await (const frame of transport.stream(request, signal)) {
          observeFrame(row, frame);
          if (frame.content) {
            hasText ||= Boolean(frame.content.trim());
            yield frame.content;
          }
        }
        signal.throwIfAborted();
        requireComplete(row.finishReason, hasText);
        failure = undefined;
      } catch (cause) {
        failure = callError(cause, signal);
        throw failure;
      } finally {
        await finishAttempt(ctx, row, failure);
      }
    }

    const iterator = tokens();
    let onAbort: (() => void) | undefined;
    function detach() {
      if (onAbort) input.signal?.removeEventListener('abort', onAbort);
    }
    return new ReadableStream(
      {
        start(controller) {
          if (!input.signal) return;
          onAbort = () => {
            stop.abort();
            void iterator.return().then(
              () => controller.error(new ModelCallError('cancelled')),
              (error: unknown) => controller.error(error),
            );
          };
          if (input.signal.aborted) onAbort();
          else input.signal.addEventListener('abort', onAbort, { once: true });
        },
        async pull(controller) {
          try {
            const next = await iterator.next();
            if (signal.aborted) return;
            if (next.done) {
              detach();
              controller.close();
            } else controller.enqueue(next.value);
          } catch (error) {
            detach();
            throw error;
          }
        },
        async cancel() {
          detach();
          stop.abort();
          await iterator.return();
        },
      },
      { highWaterMark: 0 },
    );
  }
  return { generateStructured, streamChat };
}
