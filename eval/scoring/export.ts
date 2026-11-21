import { isDeepStrictEqual } from 'node:util';
import type { Annotation, EvalCase } from '../schemas/case';
import { checkAnnotationEvidence } from '../dataset';
import { pairKey, reviewCondition, type Output, type Pool } from '../runners/records';
import { digest } from '../runners/settings';
import { emptyBallot, keySchema, type Entry } from './ballot';

export interface Reference {
  example: EvalCase;
  annotation?: Annotation;
  roleName: string;
}
interface Options {
  runId: string;
  pool: Pool;
  seed: number;
  preview: boolean;
  secondaryCases: string[];
  outputs: Output[];
  references: Map<string, Reference>;
}

const labels = { candidate: '候选人', interviewer: '面试官', unknown: '身份待确认' };
const types = {
  knowledge_gap: '知识理解',
  unclear_expression: '表达有待澄清',
  missing_project_detail: '项目细节',
  insufficient_context: '需要补充信息',
};
const order = (seed: number, group: string, id: string) => digest([seed, group, id]);
function shuffled<T>(rows: T[], seed: number, group: string, identify: (r: T) => string) {
  return rows
    .map((row) => ({ row, rank: order(seed, group, identify(row)) }))
    .sort((a, b) => a.rank.localeCompare(b.rank))
    .map((r) => r.row);
}

// Quote free text as inert Markdown, including embedded URLs and HTML.
function quote(text: string) {
  return text
    .split(/\r?\n/)
    .map((line) => '> ' + line.replace(/[\\`*_{}[\]()<>#!|~]/g, '\\$&'))
    .join('\n');
}

function confirmInput(row: Output, { example }: Reference) {
  const q = row.input,
    c = example.input;
  const dialogue = q.utterances.map((u) => ({
    utteranceId: u.utteranceId,
    speakerRole: u.speakerRole,
    text: u.text,
  }));
  const expected = [
    ...c.context,
    { utteranceId: 'current.question', speakerRole: 'interviewer', text: c.question },
    { utteranceId: 'answer', speakerRole: 'candidate', text: c.answer },
  ];
  if (
    q.roleId !== example.roleId ||
    q.resume?.text !== c.resume ||
    q.jobDescription?.text !== c.jobDescription ||
    !isDeepStrictEqual(dialogue, expected) ||
    !isDeepStrictEqual(q.questionUtteranceIds, ['current.question']) ||
    !isDeepStrictEqual(q.answerUtteranceIds, ['answer'])
  )
    throw new Error('候选人资料或问答与运行快照不一致 ' + row.caseId);
}

function render(code: string, row: Output, ref: Reference, preview: boolean, targets: number[]) {
  const { input } = ref.example;
  const parts = [
    '## ' + code + ' · ' + ref.roleName,
    '### 面试材料',
    '**简历摘录**',
    quote(input.resume),
    '**岗位描述**',
    quote(input.jobDescription),
  ];
  for (const turn of input.context)
    parts.push('**前文 · ' + labels[turn.speakerRole] + '**', quote(turn.text));
  parts.push(
    '**本题**',
    quote(input.question),
    '**回答原话**',
    quote(input.answer),
    '### 待评反馈',
  );
  const findings = row.status === 'succeeded' ? row.result.findings : [];
  if (!findings.length) parts.push('本份没有反馈条目。');
  findings.forEach((f, i) => {
    parts.push(
      '**条目 ' + (i + 1) + ' · ' + (f.issueType ? types[f.issueType] : '已展现') + '**',
      quote(f.claim),
    );
    if (f.suggestion !== null) parts.push('建议', quote(f.suggestion));
  });
  parts.push(preview ? '### 练习参考要点（未经裁决）' : '### 人工标准要点');
  if (!ref.annotation) parts.push('本案例没有练习参考要点。');
  else if (!ref.annotation.points.length) parts.push('人工确认本题没有标准问题。');
  ref.annotation?.points.forEach((p, i) => {
    parts.push(
      '**要点 ' +
        (i + 1) +
        ' · ' +
        (p.judgeable ? '可判断' : '信息不足') +
        (preview ? '' : targets.includes(i + 1) ? ' · 应检问题' : ' · 参考要点') +
        '**',
      quote(p.expectedPoint),
    );
    if (p.evidence.length) parts.push('标注所引原话', ...p.evidence.map((s) => quote(s.quote)));
  });
  return parts.join('\n\n');
}

export function exportBlind(opts: Options) {
  const { seed, outputs, references, secondaryCases, preview, pool } = opts;
  if (preview && pool !== 'scratch') throw new Error('仅 scratch 可使用未裁决参考');
  const pairs = new Set(outputs.map(pairKey));
  if (
    !references.size ||
    pairs.size !== outputs.length ||
    outputs.length !== 2 * references.size ||
    [...references.keys()].some((caseId) =>
      reviewCondition.options.some((condition) => !pairs.has(pairKey({ caseId, condition }))),
    )
  )
    throw new Error('每个案例必须包含两种条件的运行记录');
  if (
    !secondaryCases.length ||
    new Set(secondaryCases).size !== secondaryCases.length ||
    secondaryCases.some((id) => !references.has(id)) ||
    (pool === 'formal' && (references.size !== 40 || secondaryCases.length !== 10))
  )
    throw new Error('复核子集与运行不匹配');
  for (const [id, { example, annotation }] of references) {
    if (
      example.caseId !== id ||
      (!preview && (!annotation || !example.answerCategory)) ||
      (annotation && annotation.caseId !== id)
    )
      throw new Error('缺少裁决标注、回答分类或案例不匹配 ' + id);
    if (annotation) checkAnnotationEvidence(id, annotation, example);
  }
  const sorted = shuffled(outputs, seed, 'outputs', pairKey);
  const pages = new Map<string, string>();
  const rows: Entry[] = sorted.map((row, i) => {
    const ref = references.get(row.caseId)!;
    confirmInput(row, ref);
    const code = 'R' + String(i + 1).padStart(3, '0');
    const targets = (ref.annotation?.points ?? []).flatMap((p, i) => {
      if (!preview && p.isProblem === undefined && !p.issueType)
        throw new Error(row.caseId + ' 的最终标注需由人确认哪些要点属于应检问题');
      return (p.isProblem ?? (preview || !!p.issueType)) ? [i + 1] : [];
    });
    pages.set(code, render(code, row, ref, preview, targets));
    return {
      code,
      caseId: row.caseId,
      condition: row.condition,
      role: ref.example.roleId,
      family: ref.example.questionFamily,
      category: ref.example.answerCategory ?? null,
      targets,
      problemItems:
        row.status === 'succeeded' ? row.result.findings.map((f) => f.issueType !== null) : [],
      failure: row.status === 'failed' ? row.reason : null,
    };
  });
  // Do not publish a packet if free text itself names a condition or technical identifier.
  const forbidden = [
    ...reviewCondition.options,
    ...references.keys(),
    'current.question',
    ...[...references.values()].flatMap(
      (r) => r.annotation?.points.flatMap((p) => (p.criterionId ? [p.criterionId] : [])) ?? [],
    ),
  ];
  for (const page of pages.values()) {
    const plain = page.replaceAll('\\', '');
    if (
      forbidden.some((token) => plain.includes(token)) ||
      /\b(?:backend|ai_app|card|passage)\.[\w.-]+|\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/i.test(
        plain,
      )
    )
      throw new Error('材料正文含条件名或内部编号，请检查原始记录后重新导出');
  }
  const secondary = shuffled(
    rows.filter((r) => secondaryCases.includes(r.caseId)),
    seed,
    'second',
    (r) => r.code,
  ).map((r) => r.code);
  const edition = digest([
    1,
    opts.runId,
    seed,
    pool,
    preview,
    rows,
    secondary,
    [...pages.values()],
  ]);
  const key = keySchema.parse({
    version: 1,
    edition,
    runId: opts.runId,
    pool,
    preview,
    seed,
    secondary,
    rows,
  });
  function packet(assignment: 'primary' | 'secondary', codes: string[]) {
    const header = [
      '# 面试反馈盲评',
      preview ? '练习样例 · 仅用于熟悉评分流程。' : '请独立阅读并填写同目录的评分表。',
      '共 ' + codes.length + ' 份。按下列顺序阅读，编号对应评分表中的 code。',
      '先读问答和人工要点。两组共用同一份人工标准。正式评分只可匹配标为「应检问题」的要点；练习时可用已有参考要点试填。',
      '再逐条判断。问题条目的 matchedPoint 填匹配的要点编号，无匹配填 0。每个标准问题最多记一次检出。advice 填 0（无有效行动）、1（相关但行动不明确）或 2（针对问题且行动具体）。已展现条目的这两栏保留 null。',
      '每条反馈的 unsupportedNegative 填 true 或 false，表示它是否把没有讲到的内容推断成能力或经历不足。读完一份后将 reviewed 改为 true，包括没有反馈条目的材料。',
    ];
    return {
      markdown: [...header, ...codes.map((code) => pages.get(code)!)].join('\n\n') + '\n',
      ballot: emptyBallot(
        edition,
        assignment,
        codes.map((code) => rows.find((r) => r.code === code)!),
      ),
    };
  }
  return {
    key,
    primary: packet(
      'primary',
      rows.map((r) => r.code),
    ),
    secondary: packet('secondary', secondary),
  };
}
