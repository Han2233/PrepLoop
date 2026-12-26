import type { LessonAudit, LessonDraft } from './schema';

// Bind explicit identifiers across the whole draft, including illustrations that
// can precede their explanation. A binding never overrides a local numeric cue.
export function needsStatistics(fields: readonly string[]) {
  const declared = new Set<string>();
  const references = new Set<string>();
  for (const field of fields) {
    if (
      /分位|中位数|平均|均值|占比|比例|分布(?!式)|转化率|百分[比点]|%|％|\d\s*(?:毫秒|ms\b)|percentile|\bquantile\b/iu.test(
        field,
      )
    )
      return true;
    for (const match of field.matchAll(/\bp\s?(?:\d{1,2}(?:\.\d+)?|100)\b/giu)) {
      const token = match[0];
      const before = field.slice(Math.max(0, match.index - 22), match.index).trimEnd();
      const end = match.index + token.length;
      const after = field.slice(end, end + 18).trimStart();
      if (
        /耗时|延迟|时延|时长|毫秒|指标|监控|统计量|latency|\bms\b/iu.test(before + after) ||
        /^(?:的?(?:值|数值|大小|变化|趋势)|[≈=≠<>≤≥]|(?:为|是|达到|[：:+-])?\s*\d)/u.test(after) ||
        token.includes('.')
      )
        return true;
      if (
        /(?:编号|标识符?|单号|流水号?|订单号?|工单号?|样本号|方案|用户|单据|批次|对象|事件|记录|请求|节点|(?:^|[^\da-z])id)\s*[#：:=“「‘"]?$/iu.test(
          before,
        )
      ) {
        declared.add(token);
        continue;
      }
      // Only a contextual reference can inherit a binding. A bare label or an
      // unrelated occurrence of a similar percentile is still ambiguous.
      if (
        !/(?:把|将|用|是|选择|打开|查看|处理|修改|删除|保存|重试|键)$/u.test(before) &&
        !(/\p{L}$/u.test(before) && after.startsWith('"')) &&
        !/^(?:的\p{L}|首次|已|被|未|将|在|由|从|[加＋+:：]\s*[“「‘"]?\p{L})/u.test(after)
      )
        return true;
      references.add(token);
    }
  }
  return [...references].some((token) => !declared.has(token));
}

export function auditReading(fields: ReadonlyMap<string, string>) {
  const evidenceLines: Record<string, string> = {};
  for (const [field, value] of fields) {
    if (!/^step-\d+\.(body|narration|caption)$/.test(field)) continue;
    const sentences = value
      .split(/(?<=[。！？!?])|\n+/u)
      .map((s) => s.trim())
      .filter(Boolean);
    sentences.forEach((sentence, i) => {
      evidenceLines[field + '/' + (i + 1)] = sentence;
    });
  }
  return evidenceLines;
}

// Keep every sentence in evidenceLines exactly once. The draft still carries
// the visual structure and all optional exercises for an independent audit.
export function auditOutline(draft: LessonDraft) {
  return {
    ...draft,
    steps: draft.steps.map(({ body: _body, narration: _speech, diagram, ...rest }, index) => {
      const id = 'step-' + (index + 1);
      if (!diagram) return { ...rest, id };
      const { caption: _caption, ...visual } = diagram;
      return { ...rest, id, diagram: visual };
    }),
  };
}

export function effectiveSeverity(
  edit: LessonAudit['edits'][number],
  hardCheck: boolean,
): 'critical' | 'clarity' | 'polish' {
  if (
    hardCheck ||
    !edit.severity ||
    edit.severity === 'critical' ||
    edit.impact === 'wrong' ||
    edit.impact === 'uncertain'
  )
    return 'critical';
  if (edit.impact === 'blocked') return 'clarity';
  const instruction = edit.instruction.replace(
    /(?:所有|全部|原有)?(?:条件|前提|口径|分母)(?:均|都)?不变(?=[。，、！；,;!]|$)/gu,
    '',
  );
  if (
    /(?:错[误了]|不成立|误导|条件|遗漏|漏掉|矛盾|冲突|前提|缺少|因果|不一致|口径|分母|越权|并非|缺失|不正确|不准确|适用范围|无依据|证据不足|无法确认)/u.test(
      instruction,
    )
  )
    return 'critical';
  // A style keyword cannot license an unrelated instruction to change an action.
  if (edit.severity === 'polish') {
    const rest = instruction
      .replace(/(?:这|该|此|第[一二三四五六七八九十])(?:句|处|段)话?/gu, '')
      .replace(
        /(?:意思|含义|内容|原意|语义|事实)(?:均|都)?不变|不改变(?:意思|含义|原意|语义)/gu,
        '',
      )
      .replace(
        /标题|正文|口播|句子|图注|措辞|文风|语气|语序|标点|精简|冗余|自然|简洁|文采|润色|断句|调整|改用|建议|可以|略微|一下|一点|更|的|用|[\s，。？！、；,.!?;]+/gu,
        '',
      );
    if (rest) return 'clarity';
  }
  if (
    edit.severity === 'polish' &&
    !/措辞|文风|语气|语序|标点|精简|冗余|更自然|更简洁|文采|润色|断句/u.test(edit.instruction)
  )
    return 'clarity';
  return edit.severity;
}
