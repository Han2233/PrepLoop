import { expect, it } from 'vitest';
import { projectHeading } from './project-heading';

it('keeps named projects and avoids repeating a paragraph as a heading', () => {
  const roles = ['后端开发', '产品经理'];
  const goal = '明天面后端开发，想练删缓存，只有五分钟。';
  expect(projectHeading(goal + '面试准备', goal, roles)).toBe('后端开发面试准备');
  expect(projectHeading('第一轮面试', '后端开发', roles)).toBe('第一轮面试');
  expect(projectHeading('等下要投两个岗位，后端开发和产品经理。', null, roles)).toBe('面试准备');
});
