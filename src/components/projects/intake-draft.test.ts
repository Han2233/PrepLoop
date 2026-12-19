import { describe, expect, it } from 'vitest';
import {
  readGuestGoal,
  recoverIntakeDraft,
  saveGuestGoal,
  saveGuestIntake,
  saveIntakeDraft,
} from './intake-draft';

function tabStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => items.set(key, value),
    removeItem: (key: string) => items.delete(key),
  };
}

describe('intake draft in a browser tab', () => {
  it('retains the transferred text across reloads and account changes until accepted', () => {
    const storage = tabStorage();
    const handoff = 'abcdef0123456789abcdef0123456789';
    saveGuestIntake(storage, handoff, '明天准备后端和 AI 应用面试');
    expect(recoverIntakeDraft(storage, 'bob').goal).toBe('');
    expect(recoverIntakeDraft(storage, 'bob', 'some-stale-link').goal).toBe('');
    expect(recoverIntakeDraft(storage, 'alice', handoff)).toMatchObject({
      goal: '明天准备后端和 AI 应用面试',
      handedOff: true,
    });
    expect(recoverIntakeDraft(storage, 'bob', handoff).goal).toBe('');
    expect(recoverIntakeDraft(storage, 'alice')).toMatchObject({
      goal: '明天准备后端和 AI 应用面试',
      handedOff: false,
    });
    saveIntakeDraft(storage, 'alice', '');
    expect(recoverIntakeDraft(storage, 'alice').goal).toBe('');
  });

  it('keeps typed drafts and allows deliberate clearing per account', () => {
    const storage = tabStorage();
    saveIntakeDraft(storage, 'alice', '系统设计');
    saveIntakeDraft(storage, 'bob', '转化率分析');
    saveIntakeDraft(storage, 'alice', '');
    expect(recoverIntakeDraft(storage, 'alice').goal).toBe('');
    expect(recoverIntakeDraft(storage, 'bob').goal).toBe('转化率分析');
  });

  it('uses the same request ID across refreshes and drops it as soon as the text changes', () => {
    const storage = tabStorage();
    const id = '00000000-0000-4000-8000-000000000009';
    saveIntakeDraft(storage, 'alice', '数据库', id);
    expect(recoverIntakeDraft(storage, 'alice').requestId).toBe(id);
    expect(recoverIntakeDraft(storage, 'bob').requestId).toBeNull();
    saveIntakeDraft(storage, 'alice', '分布式缓存');
    expect(recoverIntakeDraft(storage, 'alice').requestId).toBeNull();
  });
});

it('restores the guest text after a visit to the demo and consumes it only for the matching handoff', () => {
  const storage = tabStorage();
  const goal = '准备缓存一致性面试';
  const handoff = 'abcdef0123456789abcdef0123456789';
  saveGuestGoal(storage, goal);
  expect(readGuestGoal(storage)).toBe(goal);
  expect(recoverIntakeDraft(storage, 'bob').goal).toBe('');
  saveGuestIntake(storage, handoff, goal);
  expect(readGuestGoal(storage)).toBe(goal);
  expect(recoverIntakeDraft(storage, 'bob', 'other').goal).toBe('');
  expect(recoverIntakeDraft(storage, 'alice', handoff).goal).toBe(goal);
  expect(readGuestGoal(storage)).toBe('');
  expect(recoverIntakeDraft(storage, 'bob', handoff).goal).toBe('');
});

it('leaves newer guest text in the tab when a previous handoff completes', () => {
  const storage = tabStorage();
  const handoff = 'abcdef0123456789abcdef0123456789';
  saveGuestGoal(storage, '准备事务隔离');
  saveGuestIntake(storage, handoff, '准备事务隔离');
  saveGuestGoal(storage, '准备接口重试');
  expect(recoverIntakeDraft(storage, 'alice', handoff).goal).toBe('准备事务隔离');
  expect(readGuestGoal(storage)).toBe('准备接口重试');
  expect(recoverIntakeDraft(storage, 'bob', handoff).goal).toBe('');
});
