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
    expect(next.map((angle) => angle.family)).toEqual(['operations', 'internet', 'internet']);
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

it.each([
  ['后端工程师', '用户转化漏斗和缓存一致性', 'software'],
  ['AI 应用后端研发工程师', '缓存与事务', 'ai'],
  ['Business Intelligence Analyst', '开发知识库报表', 'data'],
  ['产品负责人', '确认数据库接口', 'product'],
  ['客服主管', '分析渠道转化', 'support'],
  ['广告视觉设计师', '核对广告归因', 'design'],
  ['Front-end Engineer', '用户调研、数据库', 'frontend'],
  ['移动端研发', '实现前端组件', 'mobile'],
  ['测试工程师', '检查广告转化回归', 'test'],
  ['SRE 工程师', '维护数据库和缓存', 'sre'],
  ['Software Engineer - SRE', '维护数据库和缓存', 'sre'],
  ['技术平台工程师', '维护线上监控', 'platform'],
  ['Data Engineer', '分析业务漏斗', 'analytics'],
  ['用户增长运营', '内容分发', 'growth'],
  ['社区运营', '处理工单与投诉', 'content'],
  ['商家运营', '优惠券核销与推广', 'ecommerce'],
  ['广告投放优化师', '优化商品详情页', 'ads'],
  ['支付研发工程师', '维护数据库和缓存', 'payments'],
  ['云计算售前', '核对商家平台数据', 'cloudsales'],
  ['游戏客户端开发工程师', '排查移动端应用启动缓慢', 'gamedev'],
  ['活动运营', '核对平台指标', 'operations'],
])('keeps %s within its specialty when duties mention adjacent roles', (roleName, duty, family) => {
  expect(selectInterviewLibraryAngles({ roleName, duty })[0]?.family).toBe(family);
});

it('does not use online tools to infer a specialty for a stated outside role', () => {
  expect(
    selectInterviewLibraryAngles({ roleName: '门店运营主管', duty: '用小程序优化投放转化' })[0]
      ?.family,
  ).toBe('internet');
});
