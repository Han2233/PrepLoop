import { expect, it } from 'vitest';
import { warmupCard } from './preparation-warmup';

it('selects an explicitly identified role from the JD ahead of a previous goal', () => {
  expect(
    warmupCard('准备后端开发', '前端开发。负责 React 状态、React key 和组件状态重置。'),
  ).toMatchObject({ family: 'frontend', id: 'frontend.component-state' });
});

it('requires an unambiguous JD when the heading has no specific role', () => {
  expect(
    warmupCard('准备前端开发', '技术岗位。负责客户端开发，React key 是加分项。'),
  ).toBeUndefined();
  expect(
    warmupCard('准备 AI 应用开发', '负责企业知识问答。优化检索召回、知识库质量和推理成本。'),
  ).toMatchObject({ family: 'ai' });
});

it('ignores unrelated careers, optional-only requirements and a goal without a JD', () => {
  for (const text of [
    '',
    '会计岗。独立使用 A/B test 数据。',
    '数据分析师。不要求掌握 A/B test 和随机分组。',
  ]) {
    expect(warmupCard('准备数据分析师', text)).toBeUndefined();
  }
});

it('does not promote recommended skills or secondary experience to a required warmup', () => {
  expect(
    warmupCard(
      '',
      '后端开发。负责 HTTP API。只需了解 Redis 持久化与 AOF，日常不维护缓存或数据库。',
    ),
  ).toBeUndefined();
  expect(
    warmupCard('', '岗位：AI 应用开发。只读已有知识库结果，不接触检索。建议了解向量检索和重排。'),
  ).toBeUndefined();
  expect(
    warmupCard('前端开发', '前端开发。JavaScript event loop knowledge is a plus.'),
  ).toBeUndefined();
});
