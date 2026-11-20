import type { GenerationParams, LlmPurpose } from './config';

export interface TokenUsage {
  cacheHitInputTokens: number | null;
  cacheMissInputTokens: number | null;
  outputTokens: number | null;
  reasoningTokens: number | null;
}

export const unknownUsage: TokenUsage = {
  cacheHitInputTokens: null,
  cacheMissInputTokens: null,
  outputTokens: null,
  reasoningTokens: null,
};

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ModelRequest {
  purpose: LlmPurpose;
  model: string;
  params: GenerationParams;
  system: string;
  messages: readonly ChatMessage[];
  exampleJson?: string;
  offlineOutput?: () => unknown;
}

export interface ModelFrame {
  content?: string | null;
  finishReason?: string | null;
  responseModel?: string | null;
  systemFingerprint?: string | null;
  usage?: TokenUsage;
}

export interface ModelTransport {
  provider: 'fake' | 'deepseek';
  complete(request: ModelRequest, signal?: AbortSignal): Promise<ModelFrame>;
  stream(request: ModelRequest, signal: AbortSignal): AsyncIterable<ModelFrame>;
}

export type CallErrorCode =
  | 'empty_content'
  | 'truncated'
  | 'invalid_json'
  | 'invalid_schema'
  | 'unexpected_finish'
  | 'invalid_response'
  | 'provider_error'
  | 'cancelled';

export class ModelCallError extends Error {
  constructor(
    readonly code: CallErrorCode,
    readonly httpStatus: number | null = null,
  ) {
    super('Model call failed (' + code + ').');
    this.name = 'ModelCallError';
  }
}

export interface CallRecord extends TokenUsage {
  invocationId: string;
  attempt: number;
  provider: ModelTransport['provider'];
  purpose: LlmPurpose;
  requestedModel: string;
  responseModel: string | null;
  systemFingerprint: string | null;
  params: GenerationParams;
  promptRef: string;
  calledAt: Date;
  latencyMs: number;
  costUsd: number | null;
  pricingPeriod: 'peak' | 'off_peak' | null;
  priceVersion: string | null;
  finishReason: string | null;
  status: 'succeeded' | 'failed' | 'cancelled';
  errorCode: CallErrorCode | null;
  providerStatus: number | null;
  relatedType: string | null;
  relatedId: string | null;
}
