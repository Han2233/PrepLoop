import type { TokenUsage } from './types';

// USD per token in billionths of a dollar. Source checked on the version date:
// https://api-docs.deepseek.com/quick_start/pricing/
export const priceVersion = '2026-11-20';
const peakRates: Record<string, { hit: number; miss: number; output: number } | undefined> = {
  'deepseek-flash': { hit: 6, miss: 300, output: 1200 },
  'deepseek-v4-pro': { hit: 44, miss: 1320, output: 3960 },
};

// State Council holiday periods. Weekend make-up workdays still use DeepSeek's weekend tariff.
// https://www.gov.cn/gongbao/2025/issue_12406/202511/content_7048922.html
// https://www.gov.cn/zhengce/content/202611/content_7085101.htm
const holidays: Record<number, readonly (readonly [string, string])[] | undefined> = {
  2026: [
    ['01-01', '01-03'],
    ['02-15', '02-23'],
    ['04-04', '04-06'],
    ['05-01', '05-05'],
    ['06-19', '06-21'],
    ['09-25', '09-27'],
    ['10-01', '10-07'],
  ],
  2027: [
    ['01-01', '01-03'],
    ['02-05', '02-13'],
    ['04-03', '04-05'],
    ['05-01', '05-05'],
    ['06-09', '06-09'],
    ['09-15', '09-15'],
    ['10-01', '10-07'],
  ],
};

export function pricingPeriod(at: Date): 'peak' | 'off_peak' | null {
  const day = at.getUTCDay();
  const hour = at.getUTCHours();
  if (day === 0 || day === 6 || !((hour >= 1 && hour < 4) || (hour >= 6 && hour < 10)))
    return 'off_peak';
  const ranges = holidays[at.getUTCFullYear()];
  if (!ranges) return null;
  const date = at.toISOString().slice(5, 10);
  return ranges.some(([start, end]) => date >= start && date <= end) ? 'off_peak' : 'peak';
}

export function estimateCostUsd(
  model: string,
  period: ReturnType<typeof pricingPeriod>,
  usage: TokenUsage,
) {
  const rate = Object.hasOwn(peakRates, model) ? peakRates[model] : undefined;
  const { cacheHitInputTokens, cacheMissInputTokens, outputTokens } = usage;
  if (
    !rate ||
    !period ||
    cacheHitInputTokens === null ||
    cacheMissInputTokens === null ||
    outputTokens === null
  )
    return null;
  const peakTotal =
    rate.hit * cacheHitInputTokens + rate.miss * cacheMissInputTokens + rate.output * outputTokens;
  return peakTotal / (period === 'peak' ? 1_000_000_000 : 2_000_000_000);
}
