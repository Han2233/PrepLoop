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
  credentialFailure?: () => ModelCallError | undefined;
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
  | 'lesson_provider_changed'
  | 'provider_error'
  | 'cancelled';

export class ModelCallError extends Error {
  constructor(
    readonly code: CallErrorCode,
    readonly httpStatus: number | null = null,
    /** Diagnostic identifier such as `timeout` or `connection.ECONNRESET`; never a message. */
    readonly providerErrorType: string | null = null,
  ) {
    super('Model call failed (' + code + ').');
    this.name = 'ModelCallError';
  }
}

export function isCredentialFailure(
  error: unknown,
): error is ModelCallError & { httpStatus: 401 | 402 | 403 } {
  return (
    error instanceof ModelCallError &&
    error.code === 'provider_error' &&
    (error.httpStatus === 401 || error.httpStatus === 402 || error.httpStatus === 403)
  );
}

const identifier = /^[A-Za-z][A-Za-z0-9_]{0,47}$/;

/** Keeps only an identifier-shaped value, so messages and response bodies never reach records. */
export function errorIdentifier(value: unknown) {
  return typeof value === 'string' && identifier.test(value) ? value : null;
}

/** The first system error code (e.g. ECONNRESET, UND_ERR_SOCKET) along an error's cause chain. */
export function errorCauseCode(error: unknown) {
  let current = error;
  for (let depth = 0; depth < 4 && current !== null && typeof current === 'object'; depth++) {
    const code = 'code' in current ? errorIdentifier(current.code) : null;
    if (code && /^[A-Z][A-Z0-9_]+$/.test(code)) return code;
    current = 'cause' in current ? current.cause : null;
  }
  return null;
}

export function providerErrorType(kind: string, detail?: string | null) {
  return detail ? kind + '.' + detail : kind;
}

/** Describes an unclassified failure by its built-in error name and system code. */
export function describeError(error: unknown) {
  const name = error instanceof Error ? (errorIdentifier(error.name) ?? 'Error') : typeof error;
  return providerErrorType(name, errorCauseCode(error));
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
  providerErrorType: string | null;
  relatedType: string | null;
  relatedId: string | null;
}
