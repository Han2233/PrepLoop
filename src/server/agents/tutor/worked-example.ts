import { z } from 'zod';

const operand = z.number().min(-1e12).max(1e12);
export const workedExample = z.strictObject({
  facts: z.string().trim().min(1).max(320),
  conclusion: z.string().trim().min(1).max(320),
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
