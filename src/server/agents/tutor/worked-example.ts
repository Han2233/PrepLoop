import { z } from 'zod';
import { exampleProbe, runExampleProbe } from './example-probe';

export const exampleGuidance =
  '若示范的核心判断适合以下规则，在 workedExample.probe 给一个最小可复算的例子和预测，和 facts、conclusion 用同一数据。其余题省略 probe，不强套规则。' +
  'rank 比较同一批唯一编号两种次序，eligible 为符合条件的编号，hits 写前 k 名中至少一个符合的前后两个布尔值。sets 对比保留重复次数的两批编号，change 选 same、gain（仅多）、loss（仅少）、both（有多有少）。' +
  'rows 的 data 每行是[分组键,身份或null]，groups 填组数，distinct 填全表非空身份去重数。events 的 starts 按发起顺序列值，全部发起后，ends 按结束顺序列从1起的发起序号各一次，winner 是按 policy 胜出的发起序号。requires 仅用于所有条件须同时满足的规则，allowed 表示 present 是否包含 all 全部条件。';

const operand = z.number().min(-1e12).max(1e12);
export const workedExample = z.strictObject({
  facts: z.string().trim().min(1).max(320),
  conclusion: z.string().trim().min(1).max(320),
  probe: exampleProbe.optional(),
  calculations: z
    .array(
      z.strictObject({
        label: z.string().trim().min(1).max(100),
        left: operand,
        operation: z.enum(['add', 'subtract', 'multiply', 'divide', 'percent']),
        right: operand,
      }),
    )
    .max(8),
});

export function exampleIssues(example: z.infer<typeof workedExample>): string[] {
  if (!example.probe) return [];
  const check = runExampleProbe(example.probe);
  return typeof check === 'string' ? [check] : [];
}

// The calculation checks a supplied hypothesis, never its external provenance.
export function exampleEvidence(example?: z.infer<typeof workedExample>) {
  if (!example?.probe) return null;
  const check = runExampleProbe(example.probe);
  return typeof check === 'string' ? null : check;
}

// Compare decimal inputs as written in JSON. Rounding to a fixed number
// of significant digits can erase small changes on top of a large baseline.
function fraction(value: number) {
  const [coefficient, exponent = '0'] = String(value).split('e');
  const scale = (coefficient!.split('.')[1]?.length ?? 0) - Number(exponent);
  return {
    n: BigInt(coefficient!.replace('.', '')) * 10n ** BigInt(Math.max(0, -scale)),
    d: 10n ** BigInt(Math.max(0, scale)),
  };
}

function exact(n: bigint, d: bigint): number | string | null {
  if (!d) return null;
  if (d < 0n) return exact(-n, -d);
  let a = n < 0n ? -n : n;
  let b = d;
  while (b) {
    [a, b] = [b, a % b];
  }
  const numerator = n / a;
  const denominator = d / a;
  const value = Number(numerator) / Number(denominator);
  if (Number.isFinite(value)) {
    const parsed = fraction(value);
    if (parsed.n * denominator === numerator * parsed.d) return value;
  }
  return denominator === 1n ? String(numerator) : String(numerator) + '/' + String(denominator);
}

// Arithmetic is independent of the prose. A valid result cannot establish
// whether its population, units, or assumptions were the right ones.
export function exampleReadings(example?: z.infer<typeof workedExample>) {
  return (example?.calculations ?? []).map(({ label, left, operation, right }) => {
    const a = fraction(left);
    const b = fraction(right);
    const value =
      operation === 'add'
        ? exact(a.n * b.d + b.n * a.d, a.d * b.d)
        : operation === 'subtract'
          ? exact(a.n * b.d - b.n * a.d, a.d * b.d)
          : operation === 'multiply'
            ? exact(a.n * b.n, a.d * b.d)
            : exact(a.n * b.d * (operation === 'percent' ? 100n : 1n), a.d * b.n);
    return { label, value };
  });
}
