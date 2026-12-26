import { z } from 'zod';
import { lessonRetryDiagnostics, type LessonIssueLocation } from './lesson-schema-retry';
import { preparePrompt, type ModelPrompt } from './prompt';

type Row = Record<string, unknown>;
function record(value: unknown): value is Row {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function rows(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter(record) : [];
}
function location(value: unknown) {
  return typeof value === 'string' &&
    /^(?:step-[1-9]\d?\.(?:(?:body|narration|caption|diagram)\/[1-9]\d{0,2}|diagram|title|widget)|question-[1-9]\d?\.(?:answer|prompt|explanation|option-[1-9]\d?)|title|objective-[1-9]\d?)(?:\/chunk-[1-9]\d?)?$/u.test(
      value,
    )
    ? value
    : undefined;
}

// Schema validation alone cannot tell whether the retry silently reversed a
// blocking decision. Apply this guard even when a whole-table retry was required.
export function lostAuditFinding(
  first: unknown,
  reply: unknown,
  issues: Issues,
): LessonIssueLocation | undefined {
  if (!record(first) || !record(reply)) return;
  if (first.moreIssues === true && reply.moreIssues !== true) return 'moreIssues';
  if (
    record(first.timeCheck) &&
    first.timeCheck.verdict === 'revise' &&
    !(record(reply.timeCheck) && reply.timeCheck.verdict === 'revise')
  )
    return 'timeCheck';
  if (
    rows(first.checks).some(
      (c) =>
        c.task === null &&
        !rows(reply.checks).some((r) => r.criterion === c.criterion && r.task === null),
    )
  )
    return 'checks';
  if (
    rows(first.reviews).some(
      (c) =>
        c.conclusion === 'revise' &&
        !rows(reply.reviews).some(
          (r) => r.kind === c.kind && r.field === c.field && r.conclusion === 'revise',
        ),
    )
  )
    return 'reviews';
  const unresolved = (r: Row) => r.outcome === 'open' || r.outcome === 'uncertain';
  if (
    rows(first.rechecks).some(
      (c) =>
        unresolved(c) && !rows(reply.rechecks).some((r) => r.prior === c.prior && unresolved(r)),
    )
  )
    return 'rechecks';
  if (record(first.delivery)) {
    const conflict = (value: unknown) => record(value) && value.fromBasis !== value.fromRestatement;
    if (
      conflict(first.delivery.condition) &&
      !(record(reply.delivery) && conflict(reply.delivery.condition))
    )
      return 'condition';
    const terms = (delivery: unknown) =>
      record(delivery) && Array.isArray(delivery.spoken) ? rows(delivery.spoken.flat()) : [];
    const current = terms(reply.delivery);
    if (
      terms(first.delivery).some(
        (t) => t.gloss === null && !current.some((r) => r.term === t.term && r.gloss === null),
      )
    )
      return 'spoken';
  }
  // Repairs can add findings, never substitute a different one at
  // the same line. On full resubmission, only diagnosed invalid references
  // may move. Distinct problems cannot collapse to a single record.
  const remaining = rows(reply.edits);
  for (const [index, old] of rows(first.edits).entries()) {
    if (
      (old.impact === 'style' || old.severity === 'polish') &&
      (!old.impact || old.impact === 'style') &&
      (!old.severity || old.severity === 'polish')
    )
      continue;
    const invalid = (key: string) =>
      issues.some((i) => i.path[0] === 'edits' && i.path[1] === index && i.path[2] === key);
    const matchesAnchor = (e: Row) =>
      old.line !== undefined
        ? e.line === old.line || invalid('line')
        : (e.quote === old.quote || invalid('quote')) &&
          (!old.field || e.field === old.field || invalid('field') || invalid('quote'));
    const found = remaining.findIndex(
      (e) =>
        matchesAnchor(e) &&
        (!old.impact || e.impact === old.impact || invalid('impact')) &&
        (!old.severity ||
          e.severity === old.severity ||
          e.severity === 'critical' ||
          invalid('severity')) &&
        e.impact !== 'style' &&
        e.severity !== 'polish' &&
        (e.instruction === old.instruction || invalid('instruction')) &&
        (!old.verify || e.verify === old.verify || invalid('verify')) &&
        (invalid('related') ||
          !Array.isArray(old.related) ||
          old.related.every((id: unknown) => Array.isArray(e.related) && e.related.includes(id))) &&
        (invalid('criteria') ||
          !Array.isArray(old.criteria) ||
          old.criteria.every(
            (id: unknown) => Array.isArray(e.criteria) && e.criteria.includes(id),
          )),
    );
    if (found < 0) return 'edits';
    remaining.splice(found, 1);
  }
}

const groups = new Set([
  'delivery',
  'checks',
  'rechecks',
  'reviews',
  'reading',
  'timeCheck',
  'moreIssues',
]);
type Issues = readonly z.core.$ZodIssue[];

// Preserve the original messages as read-only context. The only information from the
// rejected answer sent back is an allow-listed path, line identifier or count.
export function prepareAuditGroupRetry(
  prompt: ModelPrompt,
  schema: z.ZodType,
  example: unknown,
  issues: Issues,
  first: unknown,
) {
  if (!record(first) || !record(example) || !issues.length) return;
  const wire = z.toJSONSchema(schema, { io: 'input' });
  const properties = wire.properties;
  if (!properties || !record(properties.edits)) return;

  const fields = new Set<string>();
  let detail: number | undefined;
  for (const { path, code } of issues) {
    const [key, index, field] = path;
    if (typeof key !== 'string' || !Object.hasOwn(properties, key)) return;
    if (key === 'edits' && typeof index === 'number') {
      if (
        (detail !== undefined && detail !== index) ||
        path.length !== 3 ||
        !(field === 'related' || field === 'verify') ||
        !(code === 'invalid_type' || code === 'too_small' || code === 'too_big')
      )
        return;
      detail = index;
      fields.add(field);
    } else {
      if (!groups.has(key) && !(key === 'edits' && path.length === 1 && code === 'custom')) return;
      fields.add(key);
    }
  }

  const grouped = prompt.id.endsWith('.grouped');
  if (!grouped) {
    // Classic and tightened can fill an absent section. Never ask them to
    // reinterpret an existing judgment, even when one of its fields is invalid.
    const [name] = fields;
    if (detail !== undefined || fields.size !== 1 || !name) return;
    const value = first[name];
    const expected = example[name];
    if (Array.isArray(expected) && !expected.length) return;
    const absent =
      value === undefined ||
      (name === 'timeCheck' && value === null && record(expected)) ||
      (Array.isArray(expected) && Array.isArray(value) && value.length === 0);
    if (!absent) return;
  }

  const old = rows(first.edits);
  if (!Array.isArray(first.edits) || first.edits.length !== old.length) return;
  let format: Row, sample: Row, note: string;
  let merge: (patch: Row) => Row | undefined;
  if (detail !== undefined) {
    const finding = old[detail];
    if (!finding || [...fields].some((k) => k !== 'verify' && k !== 'related')) return;
    const line = location(finding.line);
    const item = properties.edits.items;
    if (
      !line ||
      !record(item) ||
      !record(item.properties) ||
      (fields.has('related') && Array.isArray(finding.related) && finding.related.length)
    )
      return;
    format = item.properties;
    sample = { related: [], verify: '换一个条件核对结论。' };
    note =
      '只补交原句 ' +
      line +
      ' 的修改意见中缺少或格式不符的字段。独立核实全部关联位置和修订的验收办法。';
    merge = (patch) => ({ ...first, edits: old.with(detail, { ...finding, ...patch }) });
  } else {
    // An unrelated second error, or lack of space for another finding, requires
    // the full review. A local retry must never truncate or replace earlier edits.
    const names = [...fields].filter((k) => k !== 'edits');
    if (names.length > 1) return;
    const limit = properties.edits.maxItems;
    if (typeof limit !== 'number' || old.length >= limit) return;
    fields.add('edits');
    format = { ...properties, edits: { ...properties.edits, maxItems: limit - old.length } };
    sample = { ...example, edits: [] };
    const anchors = old.map((e) => location(e.line));
    if (grouped && anchors.some((id) => !id)) return;
    note =
      '只交指定分组和新增 edits。' +
      (grouped
        ? '原有修改意见按顺序指向 ' + JSON.stringify(anchors)
        : '原有修改意见共 ' + old.length + ' 条') +
      '，保持不动。新意见顺序追加，首个新增编号为 ' +
      (old.length + 1) +
      '。需要修改时必须追加具体意见或引用已有意见，不得撤回任何已判定的问题。没有新增意见时填写空数组。';
    merge = (patch) =>
      Array.isArray(patch.edits)
        ? { ...first, ...patch, edits: [...old, ...patch.edits] }
        : undefined;
  }
  const keys = [...fields].sort();
  if (keys.some((k) => !Object.hasOwn(format, k) || !Object.hasOwn(sample, k))) return;
  const select = (source: Row) => Object.fromEntries(keys.map((k) => [k, source[k]]));
  // Project only the wire schema. The merged object still has to pass the original
  // Zod schema, transformations and cross-field checks, without any relaxed limits.
  const projected = {
    ...wire,
    required: keys,
    properties: select(format),
    additionalProperties: false,
  };
  const exampleJson = JSON.stringify(select(sample));
  const prepared = preparePrompt(
    {
      id: prompt.id + '.group-retry',
      version: prompt.version + '.1',
      template:
        prompt.template +
        '\n\n按完整原稿和原审核标准重新核对。只补交下列 JSON 结构的字段，不得修改其他组。',
    },
    '\n' + JSON.stringify(projected) + '\nExample JSON output:\n' + exampleJson,
  );
  return {
    ...prepared,
    exampleJson,
    diagnostics: note + '\n' + lessonRetryDiagnostics(schema, issues),
    restore: (patch: unknown) => {
      if (
        !record(patch) ||
        Object.keys(patch).length !== keys.length ||
        !keys.every((k) => Object.hasOwn(patch, k))
      )
        return;
      return merge(patch);
    },
  };
}

// A full retry cannot reproduce private wording it was never shown. Provide
// a read-only index instead; expansion still precedes the complete validator.
export function auditRetention(first: unknown, issues: Issues) {
  if (!record(first) || !Array.isArray(first.edits)) return;
  const entries = rows(first.edits);
  if (
    !entries.length ||
    entries.length > 3 ||
    entries.length !== first.edits.length ||
    issues.some((i) => i.path[0] === 'edits')
  )
    return;
  const anchors = entries.map((e, i) => ({
    retain: i + 1,
    at: location(e.line) ?? location(e.field) ?? null,
  }));
  return {
    note:
      '完整重交。已有意见的编号和位置见下，使用 {"retain":1} 这样的编号保留原意见，无需复述其内容。按原稿重新核对全部项目，新增问题仍写完整意见。不得跳过原有实质问题。\n' +
      JSON.stringify(anchors),
    restore(reply: unknown) {
      if (!record(reply) || !Array.isArray(reply.edits)) return reply;
      const seen = new Set<number>();
      const edits: unknown[] = [];
      for (const edit of reply.edits) {
        if (!record(edit) || !Object.hasOwn(edit, 'retain')) {
          edits.push(edit);
          continue;
        }
        const n = edit.retain;
        if (
          Object.keys(edit).length !== 1 ||
          typeof n !== 'number' ||
          !Number.isInteger(n) ||
          !entries[n - 1] ||
          seen.has(n)
        )
          return;
        seen.add(n);
        edits.push(entries[n - 1]);
      }
      return { ...reply, edits };
    },
  };
}
