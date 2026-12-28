import { describe, expect, it } from 'vitest';
import { projectHeading, trimProjectTitle } from './project-heading';

describe('projectHeading & trimProjectTitle', () => {
  it('keeps named projects and avoids repeating a paragraph as a heading', () => {
    const roles = ['后端开发', '产品经理'];
    const goal = '明天面后端开发，想练删缓存，只有五分钟。';
    expect(projectHeading(goal + '面试准备', goal, roles)).toBe('后端开发面试准备');
    expect(projectHeading('第一轮面试', '后端开发', roles)).toBe('第一轮面试');
    expect(projectHeading('等下要投两个岗位，后端开发和产品经理。', null, roles)).toBe('面试准备');
  });

  it('trims long goals on clause or word boundaries to <= 18 chars without mid-word chops', () => {
    const commaGoal = '我下周面试后端开发实习，想练一次订单超时和 MySQL 事务隔离级别。';
    expect(trimProjectTitle(commaGoal)).toBe('我下周面试后端开发实习');
    expect(trimProjectTitle(commaGoal).length).toBeLessThanOrEqual(18);

    const noCommaMysql = '准备后端高并发服务 MySQL 事务隔离级别与锁机制';
    const trimmed = trimProjectTitle(noCommaMysql);
    expect(trimmed.length).toBeLessThanOrEqual(18);
    expect(trimmed).not.toContain('MySQL 事');
    expect(trimmed).not.toMatch(/MySQ?$/);

    const brokenLegacy = '我下周面试推荐算法实习想练一次订单超时和 MySQL 事面试准备';
    const canonical = projectHeading(brokenLegacy, null, ['后端开发', '产品经理']);
    expect(canonical.length).toBeLessThanOrEqual(18);
    expect(canonical).not.toContain('MySQL 事');
    expect(canonical).toBe('我下周面试推荐算法实习');
  });

  it('never appends a suffix that pushes a role title past 18 characters', () => {
    const longRole = '高级分布式存储与数据库内核工程师';
    const heading = projectHeading('非常长的原始描述，用来测试角色回退', longRole, []);
    expect(heading).toBe(longRole);
    expect(heading.length).toBeLessThanOrEqual(18);
  });
});
