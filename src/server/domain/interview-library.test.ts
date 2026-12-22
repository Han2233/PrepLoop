import { describe, expect, it } from 'vitest';
import { interviewLibraryAngles, selectInterviewLibraryAngles } from './interview-library';

describe('interview library', () => {
  it('contains distinct, versioned angles with a stated source', () => {
    expect(interviewLibraryAngles.length).toBeGreaterThanOrEqual(105);
    expect(new Set(interviewLibraryAngles.map((angle) => angle.id)).size).toBe(
      interviewLibraryAngles.length,
    );
    expect(interviewLibraryAngles.every((angle) => angle.source === 'PrepLoop')).toBe(true);
  });

  it.each([
    ['客户成功经理', '处理重点客户工单与续约', 'support'],
    ['AI 应用工程师', '维护知识库与检索增强链路', 'ai'],
    ['后端开发工程师', '维护服务接口和数据库', 'software'],
    ['前端开发工程师', '维护设计系统和前端埋点', 'frontend'],
    ['数据工程师', '跟踪数据血缘与流式处理', 'analytics'],
    ['QA Engineer', '维护端到端测试', 'test'],
    ['SRE', '负责线上监控与值班告警', 'sre'],
    ['无标准职位名', '负责商家平台、优惠券核销和活动价', 'ecommerce'],
    ['社区运营', '负责社区规则和内容分发', 'content'],
    ['内容运营', '负责日常工作', 'content'],
    ['iOS 开发工程师', '负责版本迭代', 'mobile'],
    ['游戏开发工程师', '维护匹配机制和帧率', 'gamedev'],
  ])('picks angles for %s using role and duty', (roleName, duty, family) => {
    const angles = selectInterviewLibraryAngles({ roleName, duty });
    expect(angles.map((angle) => angle.family)).toEqual([family, family, family]);
  });

  it('can rotate used angles and falls back to shared work decisions', () => {
    const input = { roleName: '活动运营', duty: '负责活动投放', limit: 3 };
    const first = selectInterviewLibraryAngles(input);
    const next = selectInterviewLibraryAngles({
      ...input,
      usedIds: first.map(({ id }) => id),
    });
    expect(next.map((angle) => angle.family)).toEqual(['operations', 'operations', 'internet']);
    expect(
      selectInterviewLibraryAngles({ roleName: '开孔工', duty: '根据图纸加工' })[0]?.family,
    ).toBe('internet');
  });

  it('does not match embedded English acronyms as independent words', () => {
    expect(
      selectInterviewLibraryAngles({ roleName: 'Unknown', duty: 'Set campaign targets' })[0],
    ).toMatchObject({ family: 'internet' });
  });
});
