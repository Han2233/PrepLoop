import { expect, it, vi } from 'vitest';
import { z } from 'zod';
import { FakeLLM } from './fake';
import { createModelAdapter } from './model';
import type { CallRecord } from './types';

const schema = z
  .strictObject({
    reading: z.strictObject({
      opening: z.array(
        z.strictObject({
          term: z.string(),
          role: z.enum(['term', 'label']),
          gloss: z.string().nullable(),
        }),
      ),
    }),
    checks: z.array(
      z.strictObject({
        criterion: z.int().positive(),
        task: z.string().nullable(),
        evidence: z.string().trim().min(1).max(20),
      }),
    ),
    quote: z.string(),
  })
  .superRefine((audit, ctx) => {
    if (audit.quote === 'unsupported' || audit.checks.some((row) => row.evidence === 'invented')) {
      ctx.addIssue({
        code: 'custom',
        path: ['quote'],
        message: 'Quote a contiguous passage of the draft.',
      });
    }
  });

const good = {
  reading: { opening: [{ term: '#1', role: 'term' as const, gloss: null }] },
  checks: [
    { criterion: 1, task: 'step-2', evidence: '按天统计付费人数' },
    { criterion: 2, task: 'step-3', evidence: '对比两组转化率' },
  ],
  quote: '独立访客',
};
const invalidRole = {
  reading: { opening: [{ term: '#1', role: 'private-invalid-enum', gloss: null }] },
};
const invalidLength = {
  checks: [good.checks[0], { ...good.checks[1]!, evidence: 'private-invalid-length'.repeat(4) }],
};
function trial(first: unknown, second: unknown) {
  const fake = new FakeLLM({
    'lesson.audit': [
      { content: typeof first === 'string' ? first : JSON.stringify(first) },
      { content: JSON.stringify(second) },
    ],
  });
  const spy = vi.spyOn(fake, 'complete');
  const rows: CallRecord[] = [];
  const kinds: string[] = [];
  const result = createModelAdapter(fake, 'deepseek-flash').generateStructured({
    purpose: 'lesson.audit',
    prompt: { id: 'audit', version: '1', template: '按原文独立审核。' },
    schema,
    example: good,
    messages: [{ role: 'user', content: 'private-source' }],
    ctx: {
      evalRunId: 'trial',
      recordCall: (row) => {
        rows.push(row);
      },
      onLessonIssue: (kind: string) => kinds.push(kind),
    },
  });
  return { result, rows, kinds, secondRequest: () => spy.mock.calls[1]![0] };
}

it.each([
  [invalidRole, 'reading.opening[0].role', 'term'],
  [invalidLength, 'checks[1].evidence', '  对比两组转化率  '],
] as const)(
  'repairs one isolated audit field and keeps all accepted values: %s',
  async (broken, path, value) => {
    const first = { ...good, ...broken, quote: 'private-valid-quote' };
    const { result, rows, kinds, secondRequest } = trial(first, { value });
    await expect(result).resolves.toMatchObject({
      output: { ...good, quote: first.quote },
      attempt: 2,
    });
    expect(kinds).toEqual(['field']);
    expect(rows).toHaveLength(2);
    expect(rows[0]!.invocationId).toBe(rows[1]!.invocationId);
    expect(rows[1]!.promptRef).toMatch(/^audit\.field-retry@/);
    const retry = secondRequest();
    expect(retry.messages[0]!.content).toBe('private-source');
    expect(retry.messages[1]!.content).toContain(path);
    expect(JSON.parse(retry.exampleJson!)).toEqual({ value: expect.any(String) });
    expect(JSON.stringify([rows, kinds, retry.system, retry.messages[1]])).not.toContain(
      'private-',
    );
  },
);

it.each([
  [{ value: 'invented' }, 'evidence'],
  [{ value: '短句', quote: 'override' }, 'constraint'],
  [{ value: '长'.repeat(21) }, 'constraint'],
  [{ value: null }, 'constraint'],
  [good, 'constraint'],
] as const)(
  'runs full refinements after repair, rejects extra fields and never retries a third time',
  async (patch, kind) => {
    const { result, rows, kinds } = trial({ ...good, ...invalidLength }, patch);
    await expect(result).rejects.toMatchObject({ code: 'invalid_schema' });
    expect(kinds).toEqual(['field', kind]);
    expect(rows).toHaveLength(2);
  },
);

it.each([
  ['{broken', 'malformed'],
  [{ ...good, ...invalidLength, ...invalidRole }, 'constraint'],
  [{ ...good, quote: 'unsupported' }, 'evidence'],
  [{ ...good, ...invalidRole, quote: 'unsupported' }, 'evidence'],
  [
    { ...good, reading: { opening: [{ term: 'private-name', role: 'wrong', gloss: null }] } },
    'constraint',
  ],
  [
    { ...good, checks: [good.checks[0], { ...invalidLength.checks[1]!, task: 'private-task' }] },
    'constraint',
  ],
] as const)(
  'keeps the full retry for malformed, ambiguous or dependent failures',
  async (first, kind) => {
    const { result, rows, kinds, secondRequest } = trial(first, good);
    await expect(result).resolves.toMatchObject({ output: good });
    expect(kinds).toEqual([kind]);
    expect(rows[1]!.promptRef).not.toContain('field-retry');
    expect(JSON.stringify([rows, kinds, secondRequest().messages.slice(1)])).not.toContain(
      'private-',
    );
  },
);

it('logs only known validation locations, even for invented paths and messages', async () => {
  const { lessonIssueLocations } = await import('./lesson-schema-retry');
  const issues = z
    .strictObject({
      delivery: z.strictObject({ spoken: z.array(z.string()) }),
      reading: z.boolean(),
    })
    .safeParse({ delivery: { spoken: [1, 2] }, reading: 0, 'private-name': true });
  if (issues.success) throw Error('Expected invalid input');
  expect(lessonIssueLocations(issues.error.issues)).toEqual(['spoken', 'reading', 'other']);
});
