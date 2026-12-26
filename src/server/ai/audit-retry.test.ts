import { expect, it, vi } from 'vitest';
import { z } from 'zod';
import { FakeLLM } from './fake';
import { createModelAdapter } from './model';
import type { CallRecord } from './types';

const edit = z.strictObject({
  line: z.string(),
  related: z.array(z.string()),
  verify: z.string().min(1),
  instruction: z.string(),
  impact: z.enum(['wrong', 'style']),
});
const schema = z
  .strictObject({
    moreIssues: z.boolean(),
    checks: z.array(z.string()),
    edits: z.array(edit).max(3),
    reviews: z.array(
      z.strictObject({
        kind: z.string(),
        conclusion: z.enum(['supported', 'revise']),
        field: z.string(),
      }),
    ),
    delivery: z.strictObject({
      spoken: z.array(z.array(z.strictObject({ term: z.string(), gloss: z.string().nullable() }))),
    }),
  })
  .superRefine(({ edits, reviews }, ctx) => {
    if (
      reviews.some(
        (r) => r.conclusion === 'revise' && !edits.some((e) => e.line.startsWith(r.field + '/')),
      )
    )
      ctx.addIssue({
        code: 'custom',
        path: ['reviews'],
        message: 'private-rule',
        params: { rule: 'conflict' },
      });
    if (edits.some((e) => e.related.includes('bad')))
      ctx.addIssue({ code: 'custom', path: ['edits'], message: 'private-second' });
  });
const original = {
  line: 'step-1.body/1',
  related: [],
  verify: 'private-verify',
  instruction: 'private-instruction',
  impact: 'wrong' as const,
};
const good = {
  moreIssues: false,
  checks: ['ok'],
  edits: [],
  reviews: [],
  delivery: { spoken: [[]] },
};
const review = { kind: 'statistics', conclusion: 'revise', field: 'step-2.body' };
const extra = { ...original, line: 'step-2.body/1' };
function run(first: unknown, second: unknown, mode = 'grouped') {
  const fake = new FakeLLM({
    'lesson.audit': [{ content: JSON.stringify(first) }, { content: JSON.stringify(second) }],
  });
  const spy = vi.spyOn(fake, 'complete');
  const rows: CallRecord[] = [];
  const events: unknown[] = [];
  const result = createModelAdapter(fake, 'fake').generateStructured({
    purpose: 'lesson.audit',
    prompt: { id: 'audit.' + mode, version: '1', template: '按原文独立审核。' },
    schema,
    example: good,
    messages: [{ role: 'user', content: 'full-draft' }],
    ctx: {
      evalRunId: 'unit',
      recordCall: (row) => {
        rows.push(row);
      },
      onLessonAuditAttempt: (event: unknown) => {
        events.push(event);
      },
    },
  });
  return { result, events, rows, request: () => spy.mock.calls[1]![0] };
}

it('rechecks a failed group against the entire draft, retaining earlier issues and appending an anchored correction', async () => {
  const { result, events, rows, request } = run(
    { ...good, edits: [original], reviews: [review] },
    { reviews: [review], edits: [extra] },
  );
  await expect(result).resolves.toMatchObject({
    output: { ...good, reviews: [review], edits: [original, extra] },
  });
  expect(events).toMatchObject([
    {
      attempt: 1,
      mode: 'grouped',
      scope: 'whole',
      outcome: 'retry',
      rules: ['conflict'],
      locations: ['reviews'],
    },
    { attempt: 2, mode: 'grouped', scope: 'group', outcome: 'accepted' },
  ]);
  expect(request().messages[0]?.content).toBe('full-draft');
  expect(request().params).toMatchObject({ maxTokens: 49152, reasoningEffort: 'high' });
  expect(JSON.stringify([request(), events, rows])).not.toContain('private-');
  expect(rows[1]?.promptRef).toContain('group-retry');
});

it('restores only missing information on an anchored finding', async () => {
  const { result, request } = run(
    { ...good, edits: [{ ...original, related: undefined, verify: undefined }] },
    { verify: '复核条件', related: ['step-1.narration/2'] },
  );
  await expect(result).resolves.toMatchObject({
    output: { edits: [{ ...original, verify: '复核条件', related: ['step-1.narration/2'] }] },
  });
  expect(request().messages.at(-1)?.content).toContain('step-1.body/1');
  expect(JSON.stringify(request())).not.toContain('private-');
});

it.each([
  { reviews: [], edits: [] },
  { reviews: [{ ...review, conclusion: 'supported' }], edits: [] },
  { reviews: [review], edits: [] },
  { reviews: [review], edits: [{ ...extra, related: ['bad'] }] },
  { reviews: [review], edits: [extra], checks: ['override'] },
  { ...good, edits: [extra] },
])(
  'rejects a repair that hides a finding, changes unrelated values or fails full validation',
  async (patch) => {
    const { result, events, rows } = run({ ...good, edits: [original], reviews: [review] }, patch);
    await expect(result).rejects.toMatchObject({ code: 'invalid_schema' });
    expect(rows).toHaveLength(2);
    expect(events[1]).toMatchObject({ scope: 'group', outcome: 'failed' });
  },
);

it('retries globally for unscoped failures but cannot clear a known finding', async () => {
  const { result, events } = run({ ...good, edits: [original], 'private-field': 1 }, good);
  await expect(result).rejects.toMatchObject({ code: 'invalid_schema' });
  expect(events[1]).toMatchObject({
    scope: 'whole',
    outcome: 'failed',
    rules: ['conflict'],
    locations: ['edits'],
  });
  expect(JSON.stringify(events)).not.toContain('private-');
});

it('keeps baseline and tightened as separate full-table controls', async () => {
  for (const mode of ['original', 'tightened']) {
    const { result, events } = run({ ...good, reviews: undefined }, good, mode);
    await expect(result).resolves.toMatchObject({ output: good });
    expect(events[1]).toMatchObject({ mode, scope: 'whole', outcome: 'accepted' });
  }
});

it('can fill one omitted original section without altering an earlier decision', async () => {
  const { result, events } = run(
    { ...good, moreIssues: undefined, edits: [original] },
    { moreIssues: false, edits: [] },
    'original',
  );
  await expect(result).resolves.toMatchObject({ output: { ...good, edits: [original] } });
  expect(events).toMatchObject([
    { mode: 'original', retryScope: 'group' },
    { scope: 'group', outcome: 'accepted' },
  ]);
});

it('asks for a full review on ambiguous original dependencies', async () => {
  const { result, events } = run(
    { ...good, moreIssues: undefined, checks: undefined },
    good,
    'original',
  );
  await expect(result).resolves.toMatchObject({ output: good });
  expect(events[1]).toMatchObject({ mode: 'original', scope: 'whole' });
});

it('does not replace an issue by a different one on the same line during a full retry', async () => {
  const { result } = run(
    { ...good, edits: [original], 'private-field': 1 },
    { ...good, edits: [{ ...original, instruction: 'different' }] },
  );
  await expect(result).rejects.toMatchObject({ code: 'invalid_schema' });
});

it.each(['original', 'tightened'])(
  'protects confirmed quotes but permits repair of an invalid citation in %s',
  async (mode) => {
    const originalIssue = {
      field: 'step-1.body',
      quote: '事实',
      severity: 'critical',
      instruction: '修正断言',
    };
    const wire = z
      .strictObject({
        edits: z
          .array(
            z.strictObject({
              field: z.string(),
              quote: z.string(),
              severity: z.enum(['critical', 'polish']),
              instruction: z.string(),
            }),
          )
          .max(3),
      })
      .superRefine((audit, ctx) => {
        audit.edits.forEach((e, i) => {
          if (e.quote === 'bad')
            ctx.addIssue({
              code: 'custom',
              params: { rule: 'invalid_reference' },
              message: 'Quote a contiguous passage of the draft.',
              path: ['edits', i, 'quote'],
            });
        });
      });
    const submit = (first: unknown, second: unknown) =>
      createModelAdapter(
        new FakeLLM({
          'lesson.audit': [first, second].map((value) => ({ content: JSON.stringify(value) })),
        }),
        'fake',
      ).generateStructured({
        purpose: 'lesson.audit',
        prompt: { id: 'audit.' + mode, version: '1', template: '审核' },
        ctx: { evalRunId: 'unit', recordCall: () => {} },
        schema: wire,
        example: { edits: [] },
        messages: [],
      });
    const invalid = { edits: [originalIssue], 'private-key': 'private-value' };
    for (const edits of [
      [],
      [{ ...originalIssue, field: 'step-2.body' }],
      [{ ...originalIssue, quote: '其他' }],
      [{ ...originalIssue, severity: 'polish' }],
    ]) {
      await expect(submit(invalid, { edits })).rejects.toMatchObject({ code: 'invalid_schema' });
    }
    await expect(
      submit({ edits: [{ ...originalIssue, quote: 'bad' }] }, { edits: [originalIssue] }),
    ).resolves.toMatchObject({ output: { edits: [originalIssue] } });
  },
);

it('lets a whole retry retain a known issue by number without seeing rejected prose', async () => {
  const first = { ...good, edits: [original], 'private-field': 'private-text' };
  const { result, request, events } = run(first, { ...good, edits: [{ retain: 1 }] });
  await expect(result).resolves.toMatchObject({ output: { edits: [original] } });
  expect(request().system).toContain('retain');
  expect(JSON.stringify([request(), events])).not.toContain('private-');
  for (const replacement of [{ retain: 2 }, { retain: 1, instruction: 'change' }]) {
    await expect(run(first, { ...good, edits: [replacement] }).result).rejects.toMatchObject({
      code: 'invalid_schema',
    });
  }
});
