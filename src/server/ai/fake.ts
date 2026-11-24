import type { LlmPurpose } from './config';
import type { ModelFrame, ModelRequest, ModelTransport } from './types';
import { ModelCallError } from './types';

export interface FakeReply extends ModelFrame {
  chunks?: readonly ModelFrame[];
  fail?: boolean;
  /** Diagnostic identifier recorded for a scripted failure. */
  errorType?: string;
}
export type FakeScripts = Partial<Record<LlmPurpose, readonly FakeReply[]>>;
const offlineUsage = {
  cacheHitInputTokens: 0,
  cacheMissInputTokens: 0,
  outputTokens: 0,
  reasoningTokens: 0,
};

export class FakeLLM implements ModelTransport {
  readonly provider = 'fake';
  private readonly replies = new Map<LlmPurpose, FakeReply[]>();

  constructor(scripts: FakeScripts = {}) {
    for (const purpose of Object.keys(scripts) as LlmPurpose[]) {
      this.replies.set(purpose, [...(scripts[purpose] ?? [])]);
    }
  }

  private nextReply(request: ModelRequest): FakeReply {
    const script = this.replies.get(request.purpose);
    if (!script)
      return {
        content: request.offlineOutput
          ? JSON.stringify(request.offlineOutput())
          : (request.exampleJson ?? '这是离线模拟回复。'),
      };
    const reply = script.shift();
    if (!reply || reply.fail)
      throw new ModelCallError('provider_error', null, reply?.errorType ?? null);
    return reply;
  }

  private frame(request: ModelRequest): FakeReply {
    return {
      responseModel: 'fake',
      systemFingerprint: 'fake-v1',
      usage: offlineUsage,
      finishReason: 'stop',
      ...this.nextReply(request),
    };
  }

  async complete(request: ModelRequest, signal?: AbortSignal) {
    signal?.throwIfAborted();
    return this.frame(request);
  }

  async *stream(request: ModelRequest, signal: AbortSignal) {
    const reply = this.frame(request);
    for (const frame of reply.chunks ?? [reply]) {
      signal.throwIfAborted();
      yield frame;
    }
  }
}
