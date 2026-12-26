import { z } from 'zod';

const short = z.string().trim().min(1).max(60);
const items = z
  .array(short)
  .max(20)
  .refine((values) => new Set(values).size === values.length);
export const readingCheckSchema = z.strictObject({
  opening: z
    .array(
      z.strictObject({
        term: z.string().min(1).max(1000),
        role: z.enum(['term', 'label']),
        gloss: z.string().trim().min(1).max(160).nullable(),
      }),
    )
    .max(12),
  comparison: z
    .strictObject({
      field: short,
      quote: z.string().trim().min(1).max(220),
      baseline: items,
      compared: items,
      claimed: items.min(1),
      scope: z.enum(['all', 'examples']),
    })
    .nullable(),
});
export type ReadingCheck = z.infer<typeof readingCheckSchema>;

function openingPositions(text: string) {
  const positions = new Map<string, number>();
  for (const match of text.matchAll(/\b[A-Za-z][A-Za-z0-9]+(?:[-_][A-Za-z0-9*]+)*/g)) {
    if (!positions.has(match[0])) positions.set(match[0], match.index);
    if (positions.size === 12) break;
  }
  return positions;
}
export function openingIdentifiers(text: string) {
  return [...openingPositions(text).keys()];
}

// Positional references keep names from the draft out of the system example.
function openingName(ref: string, terms: string[]) {
  const position = /^#([1-9]\d*)$/.exec(ref);
  return position ? terms[Number(position[1]) - 1] : ref;
}

export function readingIssues(check: ReadingCheck, fields: ReadonlyMap<string, string>) {
  const terms = openingIdentifiers(fields.get('step-1.narration') ?? '');
  const issues: string[] = [];
  const classified = new Set(check.opening.map((row) => openingName(row.term, terms)));
  if (terms.length !== check.opening.length || terms.some((t) => !classified.has(t))) {
    issues.push('Classify each listed opening identifier exactly once.');
  }
  const c = check.comparison;
  if (
    c &&
    (!fields.get(c.field)?.includes(c.quote) || c.claimed.some((name) => !c.quote.includes(name)))
  ) {
    issues.push('Quote the draft at the listed field, including every claimed item name.');
  }
  return issues;
}

// Only run set subtraction for a positive claim about membership. A negated
// action or a prerequisite is still checked in the independent semantic audit.
function assertsMembership(text: string) {
  const claim = text.replace(
    /(?:总额|净额|金额|人数|比例|总数|数量|时长)[只仅]剩(?=\s*\d)|(?:别|不要|不能|不应|不可|勿)[只仅]看|(?:不(?:会|应|得|能|允许)?|未|没有)(?:再|额外)?新增|不少于|不多于|[只仅](?:靠|凭|要|能|需|说明|表示|意味着|代表)/gu,
    '',
  );
  return /多|少|仅|只|独有|独占|特有|额外|新增|遗漏|缺失|漏掉|差集|净增|净减/u.test(claim);
}

export function unexplained(check: ReadingCheck, fields: ReadonlyMap<string, string>) {
  const opening = fields.get('step-1.narration') ?? '';
  const positions = openingPositions(opening);
  const terms = [...positions.keys()];
  return check.opening
    .map((row) => ({ ...row, term: openingName(row.term, terms) ?? row.term }))
    .filter(({ term, role, gloss }) => {
      if (role === 'label') return false;
      const end = (positions.get(term) ?? 0) + term.length;
      const restOfSentence = opening.slice(end).match(/^[^。！？!?\n]*[。！？!?]?/u)![0];
      return (
        !gloss ||
        gloss === term ||
        !/[\p{Script=Han}]/u.test(gloss) ||
        !(opening.slice(0, end) + restOfSentence).includes(gloss)
      );
    });
}

// An audit may endorse a sentence even when its own item lists contradict it.
// Derive the revision independently once the model has identified the evidence.
export function readingEdits(check: ReadingCheck, fields: ReadonlyMap<string, string>) {
  const edits: {
    quote: string;
    instruction: string;
    field: string;
    severity: 'critical' | 'clarity';
  }[] = [];
  const opening = fields.get('step-1.narration') ?? '';
  const missing = unexplained(check, fields);
  if (missing.length)
    edits.push({
      field: 'step-1.narration',
      severity: 'clarity',
      quote: opening.slice(0, 220),
      instruction:
        '先用日常用语说清眼前发生什么。' +
        missing
          .map((t) => t.term)
          .join('、')
          .slice(0, 160) +
        ' 可移到后一步，必要的名称紧挨着具体含义说。',
    });
  const c = check.comparison;
  // Parallel end-state descriptions are not assertions that one side gained an item.
  if (c && assertsMembership(c.quote)) {
    const extra = c.compared.filter((name) => !c.baseline.includes(name));
    if (
      c.claimed.some((name) => !extra.includes(name)) ||
      (c.scope === 'all' && extra.length !== c.claimed.length)
    ) {
      const expected = extra.length ? extra.join('、').slice(0, 160) : '没有额外条目';
      edits.push({
        field: c.field,
        severity: 'critical',
        quote: c.quote,
        instruction:
          '按同一组前提逐项比较，两边共有的条目要扣除。差别为「' +
          expected +
          '」。请修正讲稿点名的对象，并核对图、口播与正文。',
      });
    }
  }
  return edits;
}
