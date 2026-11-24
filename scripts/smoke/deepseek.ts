import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { generateStructured, streamChat } from '../../src/server/ai';
import { ModelCallError, type CallRecord } from '../../src/server/ai/types';
import { hasStandaloneDeepSeekKey } from '../../src/server/env';

const ctx = {
  evalRunId: 'smoke-' + randomUUID(),
  recordCall(row: CallRecord) {
    console.info(
      JSON.stringify({
        attempt: row.attempt,
        status: row.status,
        error: row.errorCode,
        httpStatus: row.providerStatus,
        errorType: row.providerErrorType,
        model: row.responseModel,
        fingerprint: row.systemFingerprint,
        promptRef: row.promptRef,
        calledAt: row.calledAt,
        pricingPeriod: row.pricingPeriod,
        cacheHit: row.cacheHitInputTokens,
        cacheMiss: row.cacheMissInputTokens,
        outputTokens: row.outputTokens,
        reasoningTokens: row.reasoningTokens,
        costUsd: row.costUsd,
        latencyMs: row.latencyMs,
      }),
    );
    if (row.status === 'succeeded' && (!row.systemFingerprint || row.costUsd === null)) {
      throw new Error('Missing fingerprint or usage for cost calculation.');
    }
  },
};

async function main() {
  if (!hasStandaloneDeepSeekKey()) {
    console.error('Set AI_PROVIDER=deepseek and supply DEEPSEEK_API_KEY to this process.');
    process.exitCode = 1;
    return;
  }
  if (process.argv.includes('--stream')) {
    const reader = streamChat({
      purpose: 'tutor.chat',
      ctx,
      prompt: { id: 'smoke.stream', version: '1', template: 'Reply with exactly OK.' },
      messages: [{ role: 'user', content: 'Confirm the connection.' }],
    }).getReader();
    let text = '';
    let chunks = 0;
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      text += next.value;
      chunks++;
    }
    if (text.trim() !== 'OK') throw new Error('Unexpected streamed answer.');
    console.info(JSON.stringify({ status: 'ok', chunks }));
    return;
  }
  const schema = z.strictObject({ status: z.literal('ok') });
  const result = await generateStructured({
    purpose: 'smoke.json',
    ctx,
    schema,
    example: { status: 'ok' },
    prompt: { id: 'smoke.json', version: '1', template: 'Return the requested connection status.' },
    messages: [{ role: 'user', content: 'Return status ok.' }],
  });
  console.info(JSON.stringify(result.output));
}

main().catch((error: unknown) => {
  console.error(
    error instanceof ModelCallError
      ? 'DeepSeek smoke failed: ' + error.code
      : 'Check the model settings and smoke output.',
  );
  process.exitCode = 1;
});
