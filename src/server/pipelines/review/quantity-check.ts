import type { QuantityCheck } from '../../agents/reviewer/schema';
import type { ReviewContext } from './context';
import type { validateFinding } from './validate-finding';

type Finding = NonNullable<ReturnType<typeof validateFinding>['finding']>;

// Read a spoken half unit as a single value, never as the whole part alone.
function withHalf(whole: string) {
  if (/^-?\d+$/u.test(whole)) return whole + '.5';
  const digits = '零一二三四五六七八九';
  const text = whole.replace('两', '二');
  if (/^[一二三四五六七八九]$/u.test(text)) return digits.indexOf(text) + '.5';
  const match = /^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/u.exec(text);
  if (match) return digits.indexOf(match[1] || '一') * 10 + digits.indexOf(match[2] || '零') + '.5';
}

// Match on the original string so a quote boundary cannot turn 21 into 1.
// Keep offsets in UTF-16, like the transcript evidence used by validateFinding.
function numbers(text: string, start = 0, end = text.length) {
  const values: string[] = [];
  const pattern =
    /((?:(?<![0-9０-９])[-−－])?[0-9０-９]+(?:[.．][0-9０-９]+)?|[负零一二两三四五六七八九十百千万亿]+)((?:个|天|年|月|周|小时|分钟|秒)半)?/gu;
  for (const match of text.matchAll(pattern)) {
    if (match.index < start || match.index + match[0].length > end) continue;
    const numeral = match[1]!.normalize('NFKC').replace('−', '-');
    const value = match[2] ? withHalf(numeral) : numeral;
    if (value && /^-?\d+(?:\.\d+)?$/u.test(value)) values.push(value);
  }
  return values;
}

// Use exact decimals. Never execute expressions suggested by the model.
function decimal(value: string) {
  const [integer, fraction = ''] = value.split('.');
  return BigInt(integer + fraction.padEnd(10, '0'));
}
const scale = decimal('1');

export function quantityError(
  { qa, utterances }: ReviewContext,
  finding: Finding,
  check?: QuantityCheck,
  materialQuote?: string,
) {
  if (finding.issueType !== null && finding.issueType !== 'knowledge_gap') return;
  const givens = qa.questionUtteranceIds.flatMap((id) => numbers(utterances.get(id)!.text));
  // Only the literal, independently verified material passage supplies new
  // operands. Scan the entire source so a partial number cannot pass.
  if (qa.questionMaterial && materialQuote) {
    const start = qa.questionMaterial.indexOf(materialQuote);
    if (start >= 0)
      givens.push(...numbers(qa.questionMaterial, start, start + materialQuote.length));
  }
  const spans = finding.evidence.filter((item) => qa.answerUtteranceIds.includes(item.utteranceId));
  if (!check)
    return givens.length >= 2 && spans.some((item) => numbers(item.quote).length)
      ? 'missing_quantity_check'
      : undefined;
  if ('notApplicable' in check) return;

  const quoted = spans.flatMap((span) =>
    numbers(utterances.get(span.utteranceId)!.text, span.charStart, span.charEnd),
  );
  const { left, right, operator, stated } = check;
  if (!givens.includes(left) || !givens.includes(right) || !quoted.includes(stated))
    return 'unanchored_quantity_check';
  const a = decimal(left),
    b = decimal(right),
    value = decimal(stated);
  if (operator === '/' && b === 0n) return 'undefined_quantity_check';
  const matches = {
    '+': a + b === value,
    '-': a - b === value,
    '*': a * b === value * scale,
    '/': a * scale === value * b,
  }[operator];
  if (matches !== (finding.issueType === null)) return 'contradictory_quantity_check';
}

// Detect an explicit worked equation attributed to the speaker using operands
// absent from the entire answer. A result alone never establishes the method.
export function unsupportedDerivation({ qa, utterances }: ReviewContext, claim: string) {
  const spoken = new Set(qa.answerUtteranceIds.flatMap((id) => numbers(utterances.get(id)!.text)));
  const equations = /(?<![\d.])\d+(?:\.\d+)?(?:\s*[-+×÷*/−]\s*\d+(?:\.\d+)?)+\s*=/gu;
  for (const sentence of claim.normalize('NFKC').split(/[。！？\n]/u)) {
    const attribution = sentence.match(
      /(?:候选人|应聘者|回答中|你)(?!没有|未|并未)[^。]{0,48}?(?:算|推导|列式|代入|写出|给出|列出|使用|采用)/u,
    );
    if (!attribution) continue;
    const credited = sentence.slice(attribution.index).split(/复核说明|独立复算|系统复算/u)[0]!;
    for (const [formula] of credited.matchAll(equations)) {
      if (numbers(formula.replace(/[-−]/gu, ' ')).some((n) => !spoken.has(n))) return true;
    }
  }
  return false;
}
