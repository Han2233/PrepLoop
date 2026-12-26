import { z } from 'zod';
import { preparePrompt, prepareStructuredPrompt, type ModelPrompt } from './prompt';

// Only these application-authored refinement messages may be sent verbatim.
const lessonRules = new Set([
  'Rank the same unique items twice and choose a cutoff within the list.',
  'Check eligibility within the stated cutoff in each order.',
  'Count both missing and additional occurrences, including duplicates.',
  'Count unique group keys and distinct non-null identities across all rows.',
  'Use each one-based start index once in the completion order.',
  'Return the winning start index under the specified policy.',
  'Allow the action only if every required condition is present.',
  'Use the numbered line from the corresponding step.',
  'Use a numbered line from this draft.',
  'Select only original candidate numbers before preparing the example.',

  'Quote the spoken explanation heard at first use.',
  'Check each narration once in order.',
  'List each term once at its first spoken step.',
  'An incomplete review must identify at least one blocking correction.',
  'Specify whether there are further unresolved findings.',
  'Address each prior issue in order with current evidence or a blocking edit.',
  'Use listed line identifiers only and give a concrete verification rule.',
  'Include the interactive visual selected in the lesson plan.',
  'Plan a widget only when the lesson plan selects one.',
  'Use distinct node ids and labels.',
  'Connect two different declared nodes, once per direction.',
  'Connect every node to the diagram.',
  'Use distinct participant ids and labels.',
  'Send messages only between declared participants.',
  'Every participant must send or receive a message.',
  'Classify each listed opening identifier exactly once.',
  'Quote the draft at the listed field, including every claimed item name.',
  'Include a period with arriving work.',
  'Use distinct state identifiers and labels.',
  'Name two distinct events and reference existing state slots.',
  'Swapping the two events must change an observable final value.',
  'Open with an illustrated explanation.',
  'Use at most one optional question across the entire lesson.',
  'Cite only supplied passages by number.',
  'Use unique options and the exact correct option as the answer.',
  'Use distinct category and series names.',
  'Each series needs one value for every category in order.',
  'Use distinct content items and identifiers.',
  'Show every shared item once and emphasize one of them.',
  'The visual treatments must visibly differ.',
  'Review the temporal decision named by the lesson plan.',
  'Identify a displayed sentence for each explained path; mark absent relevant paths missing and revise them.',
  'Identify actual teaching fields, use narration for the planned later outcome, and quote one of them in a required edit.',
  'Quote a contiguous passage of the draft.',
  'Choose a line id from the draft.',
  'Provide one audit check in order per criterion; reference an actual teaching step.',
  'A missing explanation needs a concrete edit.',
  'Review each requested kind once at a listed draft field. A revise verdict needs an edit quoting that field.',
  'Cite distinct, literal passages for the original rule and its learner-visible restatement.',
  'Different outcomes for the same case require an edit quoting the conflicting restatement.',
  'Use a literal spoken term and an explanation heard by its first step, or quote that first use in an edit.',
]);

function reason(issue: z.core.$ZodIssue): string {
  switch (issue.code) {
    case 'too_small':
    case 'too_big': {
      const measure =
        issue.origin === 'string' ? '字符串长度' : issue.origin === 'array' ? '数组项数' : '值';
      const limit = issue.code === 'too_small' ? issue.minimum : issue.maximum;
      if (issue.exact) return measure + '须等于 ' + limit;
      const sign = issue.code === 'too_small' ? '>' : '<';
      return measure + '应 ' + sign + (issue.inclusive ? '= ' : ' ') + limit;
    }
    case 'invalid_type':
      return ['string', 'number', 'int', 'boolean', 'object', 'array', 'tuple'].includes(
        issue.expected,
      )
        ? '须提供 ' + issue.expected + ' 类型'
        : '字段缺失或类型不符，请按 schema 填写';
    case 'unrecognized_keys':
      return '含未定义的字段，只保留 schema 列出的字段';
    case 'invalid_union':
    case 'invalid_value':
      return '须选用 schema 列出的取值及对应结构';
    case 'invalid_format':
      return '字段格式须符合 schema 中的规定';
    case 'custom':
      if (lessonRules.has(issue.message)) return issue.message;
  }
  return '须符合该字段的课程约束';
}

function declaredFields(node: unknown, fields: Set<string>) {
  if (!node || typeof node !== 'object') return;
  if ('properties' in node && node.properties && typeof node.properties === 'object') {
    for (const key of Object.keys(node.properties)) fields.add(key);
  }
  for (const child of Object.values(node)) declaredFields(child, fields);
}

export function lessonRetryDiagnostics(schema: z.ZodType, issues: readonly z.core.$ZodIssue[]) {
  const fields = new Set<string>();
  declaredFields(z.toJSONSchema(schema, { io: 'input' }), fields);
  const lines = issues.slice(0, 5).map((issue) => {
    let path = '$';
    for (const part of issue.path.slice(0, 12)) {
      if (typeof part === 'number' && Number.isSafeInteger(part) && part >= 0)
        path += '[' + part + ']';
      else if (typeof part === 'string' && fields.has(part)) path += '.' + part;
      else break;
    }
    return path + ' — ' + reason(issue);
  });
  return [...new Set(lines)].join('\n');
}

export function prepareLessonSchemaRetry(
  prompt: ModelPrompt,
  originalSystem: string,
  schema: z.ZodType,
  issues: readonly z.core.$ZodIssue[],
  purpose:
    | 'lesson.plan'
    | 'lesson.listen'
    | 'lesson.challenge'
    | 'lesson.generate'
    | 'lesson.revise'
    | 'lesson.audit'
    | 'lesson.opening'
    | 'lesson.audit_opening',
  retain = false,
) {
  const spokenRetry = purpose === 'lesson.audit' && lessonIssueLocations(issues).includes('spoken');
  const prepared = preparePrompt({
    id: prompt.id + '.schema-retry',
    version: prompt.version + (spokenRetry ? '.2' : '.1') + (retain ? '.1' : ''),
    template:
      originalSystem +
      (retain
        ? '\n本轮完整重交对上面的 JSON Schema 仅有一项扩展。edits 的每一项可按原结构填写，或使用 {"type":"object","required":["retain"],"properties":{"retain":{"type":"integer","minimum":1,"maximum":3}},"additionalProperties":false} 引用一条已保留的原意见。只可引用给定编号，不能重复。程序还原后按原规则验收。'
        : '') +
      (spokenRetry
        ? '\n本次重审仅对 delivery.spoken 的 gloss 增加一种精确引用方式。若一句完整口播已清楚解释术语，可用 @step-1.narration/2 这样的实际口播原句编号代替逐字摘录。只能引用首次使用之前、同句或紧接的同一步下一句，不能把只出现该词的句子当作解释。没有解释仍填 null，并按原要求给出修改意见。每步都须有一个数组，仅在首次使用的步骤列出该词。'
        : '') +
      (purpose === 'lesson.audit' || purpose === 'lesson.audit_opening'
        ? '\n\n上次审课结果未通过结构校验。参考最后一条消息的字段位置和约束，重新核对原稿，按审课 schema 返回完整 JSON 对象。'
        : purpose === 'lesson.opening' || prompt.id.includes('.continuation')
          ? '\n\n上次草稿未通过结构校验。参考最后一条消息中的字段位置和约束，保留原任务场景和条件，按 schema 重新生成完整 JSON 对象，只返回当前要求的部分。'
          : '\n\n上次课程稿未通过结构校验。参考最后一条消息中的字段位置和约束，保留原任务场景和约束，按原材料与完整 schema 重新生成完整 JSON 对象。只返回完整课程。'),
  });
  return { ...prepared, diagnostics: lessonRetryDiagnostics(schema, issues) };
}

export const lessonIssueLocation = z.enum([
  'spoken',
  'condition',
  'reading',
  'checks',
  'timeCheck',
  'rechecks',
  'edits',
  'reviews',
  'moreIssues',
  'diagram',
  'steps',
  'workedExample',
  'boundaries',
  'other',
]);
export type LessonIssueLocation = z.infer<typeof lessonIssueLocation>;

const auditRule = z.enum([
  'invalid_type',
  'unrecognized_keys',
  'invalid_value',
  'invalid_union',
  'too_small',
  'too_big',
  'invalid_reference',
  'duplicate_reference',
  'coverage',
  'conflict',
  'constraint',
  'invalid_json',
  'empty_content',
  'truncated',
  'other',
]);
const retryScope = z.enum(['whole', 'field', 'group']);
export const lessonAuditAttempt = z.strictObject({
  invocationId: z.uuid(),
  attempt: z.union([z.literal(1), z.literal(2)]),
  latencyMs: z.int().nonnegative(),
  mode: z.enum(['original', 'tightened', 'grouped']),
  scope: retryScope,
  retryScope: retryScope.optional(),
  outcome: z.enum(['accepted', 'retry', 'failed', 'cancelled']),
  rules: z.array(auditRule),
  locations: z.array(lessonIssueLocation),
});
export type LessonAuditAttempt = z.infer<typeof lessonAuditAttempt>;

export function auditRules(issues: readonly z.core.$ZodIssue[], errorCode: string | null) {
  if (!issues.length) {
    const code = auditRule.safeParse(errorCode);
    return code.success ? [code.data] : [];
  }
  return [
    ...new Set(
      issues.map((issue) => {
        if (issue.code === 'custom') {
          const rule = auditRule.safeParse(issue.params?.rule);
          if (rule.success) return rule.data;
          if (lessonRules.has(issue.message)) {
            if (/require an edit|blocking|needs a concrete edit|needs an edit/u.test(issue.message))
              return 'conflict';
            if (/cite|quote|line id|literal|fields/iu.test(issue.message))
              return 'invalid_reference';
            if (/each|once|criterion|evidence/iu.test(issue.message)) return 'coverage';
          }
          return 'constraint';
        }
        const rule = auditRule.safeParse(issue.code);
        return rule.success ? rule.data : 'other';
      }),
    ),
  ];
}

// Only application-owned identifiers reach diagnostics. A model can put
// arbitrary personal information into a property name or a custom message.
export function lessonIssueLocations(issues: readonly z.core.$ZodIssue[]) {
  const names = new Set<LessonIssueLocation>();
  for (const issue of issues) {
    if (issue.code === 'custom' && lessonRules.has(issue.message)) {
      if (/spoken|narration once/u.test(issue.message)) {
        names.add('spoken');
        continue;
      }
      if (issue.path[0] === 'delivery') {
        names.add('condition');
        continue;
      }
    }
    const field = issue.path.includes('diagram')
      ? 'diagram'
      : issue.path[0] === 'delivery'
        ? issue.path[1]
        : issue.path[0];
    const safe = lessonIssueLocation.safeParse(field);
    names.add(safe.success ? safe.data : 'other');
  }
  return [...names];
}

export function lessonIssueCategory(issues: readonly z.core.$ZodIssue[]) {
  if (!issues.length || issues.some((i) => i.code === 'invalid_type' && !i.path.length))
    return 'malformed';
  if (
    issues.some(
      (i) =>
        i.path.includes('quote') ||
        (i.code === 'custom' &&
          lessonRules.has(i.message) &&
          /quote|cite|literal|evidence|line id/i.test(i.message)),
    )
  )
    return 'evidence';
  return 'constraint';
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Only application-defined paths can be patched. A model can supply a value, never a path.
// Numbered references avoid replaying draft text or a failed model answer in diagnostics.
function auditTarget(json: unknown, issue: z.core.$ZodIssue) {
  if (!record(json)) return;
  const path = issue.path;
  const index = path.at(-2);
  if (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0) return;
  if (
    path.length === 5 &&
    path[0] === 'delivery' &&
    path[1] === 'spoken' &&
    typeof path[2] === 'number' &&
    Number.isSafeInteger(path[2]) &&
    path[2] >= 0 &&
    path[2] < 6 &&
    index === 0 &&
    path[4] === 'gloss' &&
    issue.code === 'custom' &&
    issue.message === 'Quote the spoken explanation heard at first use.' &&
    record(json.delivery)
  ) {
    const step = path[2];
    const delivery = json.delivery;
    const spoken = delivery.spoken;
    if (!Array.isArray(spoken)) return;
    const rows: unknown = spoken[step];
    if (!Array.isArray(rows) || rows.length !== 1) return;
    const row: unknown = rows[0];
    if (!record(row) || typeof row.term !== 'string' || typeof row.gloss !== 'string') return;
    const position = z
      .object({ start: z.int().min(0).max(999), length: z.int().positive().max(50) })
      .safeParse(issue.params);
    if (!position.success) return;
    const { start, length } = position.data;
    return {
      term: row.term.trim(),
      hint:
        '$.delivery.spoken[' +
        step +
        '][0].gloss — 依次拼接 step-' +
        (step + 1) +
        '.narration 的口播原句，找到第 ' +
        (start + 1) +
        ' 至 ' +
        (start + length) +
        ' 字的术语。term 必须逐字返回这个术语。value 只填首次提及前、同句或紧接下一句已经说清含义的连续原文。没有解释、无法定位或有歧义均填 null，不能引用正文、后续步骤或编写新解释。',
      type: z.string().trim().min(1).max(220).nullable(),
      example: '对应的口播解释。',
      apply: (gloss: string) => ({
        ...json,
        delivery: { ...delivery, spoken: spoken.with(step, [{ ...row, gloss }]) },
      }),
    };
  }
  if (
    path.length === 4 &&
    path[0] === 'reading' &&
    path[1] === 'opening' &&
    path[3] === 'role' &&
    issue.code === 'invalid_value' &&
    record(json.reading)
  ) {
    const reading = json.reading;
    const rows: unknown = reading.opening;
    if (!Array.isArray(rows)) return;
    const row: unknown = rows[index];
    if (!record(row) || row.term !== '#' + (index + 1) || row.gloss !== null) return;
    return {
      hint:
        '$.reading.opening[' +
        index +
        '].role — 重新判定 openingIdentifiers 第 ' +
        (index + 1) +
        ' 项。专业原理、参数、度量或缩写用 term，品牌、人名、样例字段值或编号用 label。',
      type: z.enum(['term', 'label']),
      example: 'term',
      apply: (role: string) => ({
        ...json,
        reading: { ...reading, opening: rows.with(index, { ...row, role }) },
      }),
    };
  }
  if (
    path.length === 3 &&
    path[0] === 'checks' &&
    path[2] === 'evidence' &&
    (issue.code === 'too_small' || issue.code === 'too_big') &&
    issue.origin === 'string'
  ) {
    const rows = json.checks;
    if (!Array.isArray(rows)) return;
    const row: unknown = rows[index];
    if (!record(row) || row.criterion !== index + 1 || typeof row.task !== 'string') return;
    const step = /^step-([1-9]\d?)$/.exec(row.task);
    if (!step) return;
    return {
      hint:
        '$.checks[' +
        index +
        '].evidence — 对照 criteria 第 ' +
        (index + 1) +
        ' 项和教学步骤第 ' +
        Number(step[1]) +
        ' 步，只写该步实际展示的事实或例子。' +
        reason(issue) +
        '。若该步并未示范这一点，将 value 设为 null，不得编造。',
      type: z.string().trim().min(1).nullable(),
      example: '此处示范的具体事实。',
      apply: (evidence: string) => ({ ...json, checks: rows.with(index, { ...row, evidence }) }),
    };
  }
}

export function prepareAuditFieldRetry(
  prompt: ModelPrompt,
  schema: z.ZodType,
  issues: readonly z.core.$ZodIssue[],
  json: unknown,
) {
  if (issues.length !== 1) return;
  const target = auditTarget(json, issues[0]!);
  if (!target) return;
  // Invalid enums can stop Zod before cross-field rules run. Probe with a temporary
  // valid shape to detect unrelated issues; the probe is never returned or persisted.
  if (issues[0]!.code === 'invalid_value') {
    const probe = schema.safeParse(target.apply(target.example));
    if (!probe.success) return { additionalIssues: probe.error.issues };
  }
  const envelope = target.term
    ? z.strictObject({ term: z.string().trim().min(1).max(50), value: target.type })
    : z.strictObject({ value: target.type });
  const example = target.term
    ? { term: '术语原文', value: target.example }
    : { value: target.example };
  const prepared = prepareStructuredPrompt(
    {
      id: prompt.id + '.field-retry',
      version: prompt.version + (issues[0]!.path[0] === 'delivery' ? '.2' : '.1'),
      template:
        prompt.template +
        '\n\n本次仅补交最后一条消息指定的一项。保留原审课标准，依据原稿独立核验。只返回含 value 的 JSON 对象，禁止输出整份审核表、字段路径或其他内容。',
    },
    envelope,
    example,
  );
  return {
    ...prepared,
    diagnostics: target.hint,
    exampleJson: JSON.stringify(example),
    restore: (reply: unknown) => {
      const result = envelope.safeParse(reply);
      if (
        target.term &&
        (!result.success || !('term' in result.data) || result.data.term !== target.term)
      )
        return;
      return result.success && result.data.value !== null
        ? target.apply(result.data.value)
        : undefined;
    },
  };
}
