import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { auditRetention, lostAuditFinding, prepareAuditGroupRetry } from './audit-group-retry';
import {
  accountCallError,
  callError,
  finishAttempt,
  newAttempt,
  observeFrame,
  type CallContext,
} from './call-record';
import { generationParams, type LlmPurpose } from './config';
import {
  auditRules,
  type LessonAuditAttempt,
  type LessonIssueLocation,
  lessonIssueCategory,
  lessonIssueLocations,
  prepareAuditFieldRetry,
  prepareLessonSchemaRetry,
} from './lesson-schema-retry';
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

// A personal key can be added or removed between attempts. Never mix
// offline and paid output under the same lesson identity.
function checkTransport(ctx: CallContext, transport: ModelTransport) {
  if (ctx.expectedLessonProvider && ctx.expectedLessonProvider !== transport.provider)
    throw new ModelCallError('lesson_provider_changed');
  const blocked = transport.credentialFailure?.();
  if (blocked) throw accountCallError(ctx, blocked);
}

function parseOutput<S extends z.ZodType>(
  content: string,
  schema: S,
  restore?: (reply: unknown) => unknown,
) {
  let json: unknown;
  try {
    json = JSON.parse(content);
  } catch {
    throw new ModelCallError('invalid_json');
  }
  if (restore) json = restore(json);
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    return {
      success: false as const,
      json,
      issues: [
        { code: 'invalid_type', expected: 'object', path: restore ? ['value'] : [], message: '' },
      ] satisfies z.core.$ZodIssue[],
    };
  }
  const parsed = schema.safeParse(json);
  return parsed.success ? parsed : { success: false as const, issues: parsed.error.issues, json };
}

const retryable = new Set<ModelCallError['code']>([
  'empty_content',
  'truncated',
  'invalid_json',
  'invalid_schema',
]);

const interviewRetryHints = new Map<string, string>([
  [
    'question',
    '只问一项，换一个考查同一能力的小场景。候选人看不到练习材料，题面须给出所需数据和条件。最多 160 字。',
  ],
  ['material', '仅在允许看材料时提供必要事实，题干提到材料时一定附上相应内容。材料须用短文本。'],
  ['basis', '个人经历依据只可逐字引用简历或候选人原话，否则改成假设并填 null。'],
  ['questionTemplateId', '仅逐字使用提供的模板才填对应 ID，独立出题则填 null。'],
  ['answerQuote', '只引用最后一次回答中的连续原话；无需追问时选择 next_question。'],
  ['targetCriterionIds', '只填适用且已提供的评价要点 ID，不重复。可以填空数组。'],
  ['decision', '只能选择 follow_up 或 next_question。'],
  ['rationale', '用一句话说明决定的理由。'],
]);

// Diagnostic labels are allow-listed. Paths, messages and input text can all include user data.
function interviewIssue(issue: z.core.$ZodIssue) {
  const rule = issue.code === 'custom' ? issue.params?.rule : undefined;
  if (
    typeof rule === 'string' &&
    ['repeat', 'context', 'numbers', 'options', 'multi_task', 'drift'].includes(rule)
  )
    return rule;
  const key = issue.path[0];
  return typeof key === 'string' && interviewRetryHints.has(key) ? key : 'shape';
}

export function createModelAdapter(
  source: ModelTransport | ((ctx: CallContext) => Promise<ModelTransport>),
  model: string,
) {
  const resolveTransport = typeof source === 'function' ? source : () => source;
  async function generateStructured<S extends z.ZodType>(input: StructuredInput<S>) {
    const { purpose, prompt, messages, schema, example, ctx, signal } = input;
    const prepared = prepareStructuredPrompt(prompt, schema, example);
    let promptRef = prepared.promptRef;
    let request: ModelRequest = {
      purpose,
      model,
      system: prepared.system,
      messages,
      params: generationParams(purpose, 'json_object', prompt.id),
      exampleJson: JSON.stringify(example),
      offlineOutput: input.offlineOutput,
    };
    const invocationId = randomUUID();
    const auditMode = prompt.id.endsWith('.grouped')
      ? 'grouped'
      : prompt.id.endsWith('.tightened')
        ? 'tightened'
        : 'original';
    let retryScope: LessonAuditAttempt['scope'] = 'whole';
    let conflict: LessonIssueLocation | undefined;
    let restoreAudit: ((reply: unknown) => unknown) | undefined;
    for (let attempt = 1; ; attempt++) {
      if (signal?.aborted) throw new ModelCallError('cancelled');
      await ctx.beforeCall?.(purpose);
      if (signal?.aborted) throw new ModelCallError('cancelled');
      const transport = await resolveTransport(ctx);
      if (signal?.aborted) throw new ModelCallError('cancelled');
      checkTransport(ctx, transport);
      const row = newAttempt(transport.provider, request, promptRef, ctx, invocationId, attempt);
      let output: z.output<S>;
      let issues: readonly z.core.$ZodIssue[] = [];
      const traceAudit = (outcome: LessonAuditAttempt['outcome']) => {
        if (purpose === 'lesson.audit')
          ctx.onLessonAuditAttempt?.({
            invocationId,
            attempt: attempt === 1 ? 1 : 2,
            latencyMs: row.latencyMs,
            mode: auditMode,
            scope: attempt === 1 ? 'whole' : retryScope,
            ...(outcome === 'retry' && { retryScope }),
            outcome,
            rules: auditRules(issues, row.errorCode),
            locations: lessonIssueLocations(issues),
          });
      };
      try {
        const frame = await transport.complete(request, signal);
        observeFrame(row, frame);
        signal?.throwIfAborted();
        const content = frame.content ?? '';
        requireComplete(row.finishReason, Boolean(content.trim()));
        const parsed = parseOutput(content, schema, restoreAudit);
        if (!parsed.success) {
          issues = conflict
            ? [{ code: 'custom', message: '', params: { rule: 'conflict' }, path: [conflict] }]
            : parsed.issues;
          if (
            ctx.onInterviewIssue &&
            (purpose === 'interview.question' || purpose === 'interview.follow_up')
          )
            for (const kind of new Set(issues.map(interviewIssue))) ctx.onInterviewIssue(kind);
          if (
            attempt === 1 &&
            (purpose === 'lesson.plan' ||
              purpose === 'lesson.listen' ||
              purpose === 'lesson.challenge' ||
              purpose === 'lesson.generate' ||
              purpose === 'lesson.revise' ||
              purpose === 'lesson.audit' ||
              purpose === 'lesson.opening' ||
              purpose === 'lesson.audit_opening')
          ) {
            const candidate =
              purpose === 'lesson.audit'
                ? prepareAuditFieldRetry(prompt, schema, issues, parsed.json)
                : undefined;
            if (candidate?.additionalIssues) issues = [...issues, ...candidate.additionalIssues];
            const field = candidate && 'restore' in candidate ? candidate : undefined;
            const group =
              purpose === 'lesson.audit' && !field && !candidate?.additionalIssues
                ? prepareAuditGroupRetry(prompt, schema, example, issues, parsed.json)
                : undefined;
            const partial = field ?? group;
            const retention =
              purpose === 'lesson.audit' && !partial
                ? auditRetention(parsed.json, issues)
                : undefined;
            const retry =
              partial ??
              prepareLessonSchemaRetry(
                prompt,
                prepared.system,
                schema,
                issues,
                purpose,
                !!retention,
              );
            retryScope = field ? 'field' : group ? 'group' : 'whole';
            restoreAudit =
              purpose === 'lesson.audit'
                ? (reply) => {
                    const merged = partial
                      ? partial.restore(reply)
                      : retention
                        ? retention.restore(reply)
                        : reply;
                    conflict = lostAuditFinding(parsed.json, merged, issues);
                    return conflict ? undefined : merged;
                  }
                : partial?.restore;
            request = {
              ...request,
              ...(partial && { exampleJson: partial.exampleJson, offlineOutput: undefined }),
              system: retry.system,
              messages: [
                ...messages,
                {
                  role: 'user',
                  content: retention
                    ? retry.diagnostics + '\n' + retention.note
                    : retry.diagnostics,
                },
              ],
            };
            promptRef = retry.promptRef;
          }
          throw new ModelCallError('invalid_schema');
        }
        output = parsed.data;
      } catch (cause) {
        const error = callError(cause, signal);
        await finishAttempt(ctx, row, error);
        traceAudit(
          error.code === 'cancelled'
            ? 'cancelled'
            : attempt === 1 && retryable.has(error.code)
              ? 'retry'
              : 'failed',
        );
        if (
          purpose.startsWith('lesson.') &&
          error.code !== 'truncated' &&
          retryable.has(error.code)
        )
          ctx.onLessonIssue?.(
            attempt === 1 && retryScope === 'field' ? 'field' : lessonIssueCategory(issues),
            lessonIssueLocations(issues),
          );
        if (attempt === 1 && retryable.has(error.code)) {
          if (purpose === 'interview.question' || purpose === 'interview.follow_up') {
            const hints = [
              ...new Set(
                issues.flatMap(({ path }) => {
                  const field = path[0];
                  if (typeof field !== 'string') return [];
                  const hint = interviewRetryHints.get(field);
                  return hint ? [field + '：' + hint] : [];
                }),
              ),
            ];
            const probe =
              purpose === 'interview.follow_up' &&
              prompt.id.startsWith('interview.follow_up.session');
            const repeated =
              purpose === 'interview.question' &&
              prompt.id.startsWith('interview.question.session') &&
              issues.some((issue) => interviewIssue(issue) === 'repeat');
            if (repeated)
              hints.push(
                '这个案例已经问过。不用原练习中的数字、代号或选项。保留当前考点，另设一个完整的小场景，例如出现了两份相冲突的记录，问对方如何做一个决定。不要只改数值或换个措辞。',
              );
            if (probe) {
              // Never prompt a probe retry to invent an alternative exercise.
              const index = hints.findIndex((hint) => hint.startsWith('question：'));
              if (index >= 0) hints.splice(index, 1);
              hints.push(
                '只澄清刚才回答中最重要的一点，去掉第二个问题和“为什么”。如果没有必要继续，返回 next_question，不要生成下一题，也不填 question。',
              );
            }
            const retry = preparePrompt({
              id: prompt.id + '.retry',
              version:
                prompt.version +
                (repeated
                  ? '.4'
                  : probe || hints.some((hint) => hint.startsWith('material'))
                    ? '.3'
                    : '.2'),
              template:
                prepared.system +
                '\n\n上次输出未通过检查。重新生成一个符合 schema 的完整 JSON 对象。' +
                (error.code === 'truncated' ? '上次输出截断，尽快完成简短输出。' : '') +
                (hints.length ? '\n' + hints.join('\n') : ''),
            });
            request = { ...request, system: retry.system };
            promptRef = retry.promptRef;
          }
          continue;
        }
        throw accountCallError(ctx, error);
      }
      await finishAttempt(ctx, row);
      traceAudit('accepted');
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
      params: generationParams(purpose, 'text', prompt.id),
    };
    const stop = new AbortController();
    const signal = stop.signal;

    async function* tokens() {
      if (signal.aborted) throw new ModelCallError('cancelled');
      await ctx.beforeCall?.(purpose);
      if (signal.aborted) throw new ModelCallError('cancelled');
      const transport = await resolveTransport(ctx);
      if (signal.aborted) throw new ModelCallError('cancelled');
      checkTransport(ctx, transport);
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
        throw accountCallError(ctx, failure);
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
