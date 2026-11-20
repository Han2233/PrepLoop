import { describe, expect, it } from 'vitest';
import { estimateCostUsd, pricingPeriod } from './pricing';

describe('DeepSeek tariff periods in UTC', () => {
  it.each([
    ['2026-11-20T00:59:59Z', 'off_peak'],
    ['2026-11-20T01:00:00Z', 'peak'],
    ['2026-11-20T03:59:59Z', 'peak'],
    ['2026-11-20T04:00:00Z', 'off_peak'],
    ['2026-11-20T05:59:59Z', 'off_peak'],
    ['2026-11-20T06:00:00Z', 'peak'],
    ['2026-11-20T09:59:59Z', 'peak'],
    ['2026-11-20T10:00:00Z', 'off_peak'],
    ['2026-09-20T02:00:00Z', 'off_peak'],
    ['2026-10-06T06:00:00Z', 'off_peak'],
    ['2027-06-09T02:00:00Z', 'off_peak'],
    ['2028-02-01T02:00:00Z', null],
  ])('%s is %s', (timestamp, expected) => {
    expect(pricingPeriod(new Date(timestamp!))).toBe(expected);
  });
  it('charges cache hits, misses and output once, preserving unknown estimates', () => {
    const usage = {
      cacheHitInputTokens: 1000,
      cacheMissInputTokens: 2000,
      outputTokens: 300,
      reasoningTokens: 210,
    };
    expect(estimateCostUsd('deepseek-flash', 'peak', usage)).toBe(0.000966);
    expect(estimateCostUsd('deepseek-flash', 'off_peak', usage)).toBe(0.000483);
    expect(estimateCostUsd('deepseek-v4-pro', 'peak', usage)).toBe(0.003872);
    expect(
      estimateCostUsd('deepseek-flash', 'off_peak', { ...usage, cacheMissInputTokens: null }),
    ).toBeNull();
    expect(estimateCostUsd('unknown', 'peak', usage)).toBeNull();
    expect(estimateCostUsd('deepseek-flash', null, usage)).toBeNull();
  });
});
