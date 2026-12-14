import { describe, expect, it } from 'vitest';
import { demoAnswers, demoOrders, demoReference } from './cache-scenario';

describe('public sample lesson', () => {
  it('changes the observed cache value when the read moves across the commit', () => {
    const [readFirst, commitFirst] = demoOrders;
    expect(readFirst.events[1]).toContain('100 元');
    expect(commitFirst.events[1]).toBe(readFirst.events[2]);
    expect(readFirst.cachedPrice).toBe(100);
    expect(commitFirst.cachedPrice).toBe(120);
  });

  it('links each sample feedback to a distinct answer and retains the reference reasoning', () => {
    expect(new Set(demoAnswers.map(({ id }) => id)).size).toBe(demoAnswers.length);
    expect(demoAnswers[0].feedback).toContain('写回缓存');
    expect(demoAnswers[1].feedback).toContain('缓存没命中');
    expect(demoReference).toContain('不会自动修改缓存');
  });
});
