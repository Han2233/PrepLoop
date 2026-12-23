import { expect, test } from 'vitest';
import { growthTargets } from './practice-growth';
import { selectInterviewLibraryAngles } from './interview-library';
import { matchPublicCards, publicExercises, canAskHandoff, inferFormat } from './interview-depth';

test('ordinary shifts must not crowd out the subject of a technical interview', () => {
  const duty = '每月参与一次轮值';
  expect(
    selectInterviewLibraryAngles({ roleName: '开发工程师', duty, limit: 10 }).some(
      (a) => a.dimension === 'handoff',
    ),
  ).toBe(false);
  const seeds = [duty, '优化数据库性能'].map((duty, area) => ({
    duty,
    area,
    title: duty,
    skillId: 'p' + area,
    criteria: [],
    core: true,
    exercise: duty,
  }));
  expect(growthTargets('开发工程师', seeds, new Set(), 6, 0).map((t) => t.duty)).not.toContain(
    duty,
  );
  expect(canAskHandoff('视频剪辑研发', duty)).toBe(false);
  expect(canAskHandoff('轮班运维工程师', '夜班交接告警记录')).toBe(true);
});

test('a skill keyword is not a license to cross the role boundary', () => {
  expect(matchPublicCards('广告视觉设计师', '数据库事务与联合索引')).toEqual([]);
  expect(matchPublicCards('游戏策划', '用户召回，改进检索增强')).toEqual([]);
  expect(matchPublicCards('移动端研发', '不相关的新功能')).toEqual([]);
  expect(
    matchPublicCards('企业产品经理', '在数据库事务工具里做用户调研').every(
      (c) => c.family === 'product',
    ),
  ).toBe(true);
});
test('an eligible card provides different goals for principles and hands-on practice', () => {
  const spec = { title: '联合索引', duties: ['优化联合索引'] };
  const topics = publicExercises('后端工程师', spec, []);
  expect(topics.map((t) => t.format)).toEqual(['foundation', 'task']);
  expect(topics[0]!.criteria).not.toEqual(topics[1]!.criteria);
  expect(publicExercises('后端工程师', spec, topics)).toEqual([]);
  expect(inferFormat('写出一个计算留存率的 SQL 查询。')).toBe('task');
  expect(inferFormat('为什么要先确定分母？')).toBe('foundation');
});

test('shift responsibility must be explicit and central', () => {
  expect(canAskHandoff('后端开发', '配合轮班团队处理告警')).toBe(false);
  expect(canAskHandoff('后端开发', '协助值守同事排查故障')).toBe(false);
  expect(canAskHandoff('后端开发', '负责版本发布与工作交班')).toBe(false);
  expect(canAskHandoff('SRE', '偶尔参与夜班告警')).toBe(false);
  expect(canAskHandoff('SRE', '负责轮值和告警交接')).toBe(false);
  expect(canAskHandoff('SRE', '主要负责夜班值守及应急处置')).toBe(true);
  expect(canAskHandoff('轮班运维', '当班告警的交接清单')).toBe(true);
  expect(canAskHandoff('值班专项', '')).toBe(true);
});

test('only compatible specialties may use role-wide public cards', () => {
  expect(matchPublicCards('广告投放视觉设计师', '转化跟踪与归因窗口')).toEqual([]);
  expect(
    matchPublicCards('商家运营', '活动效果和分层触达').some((c) => c.family === 'operations'),
  ).toBe(true);
  expect(
    matchPublicCards('广告投放优化师', '活动效果和营销归因').some((c) => c.family === 'operations'),
  ).toBe(true);
  expect(matchPublicCards('支付研发', '活动效果和营销归因')).toEqual([]);
  expect(matchPublicCards('金融分析师', 'sql去重与用户留存')).toEqual([]);
  expect(
    matchPublicCards('AI 应用后端研发', '按function-calling设置接口').some(
      (c) => c.id === 'ai.tool-contract',
    ),
  ).toBe(true);
});

test('an ambiguous title needs corroboration from the current JD before opening another family', () => {
  const title = '企业搜索服务岗';
  const duties = '优化向量召回与检索重排，负责模型评估。';
  expect(matchPublicCards(title, '文档分段', duties).some((c) => c.family === 'ai')).toBe(true);
  expect(
    matchPublicCards('体验优化岗', '首屏性能', '优化浏览器渲染，负责首屏性能和前端组件').some(
      (c) => c.family === 'frontend',
    ),
  ).toBe(true);
  expect(matchPublicCards(title, '重排', '优化向量召回')).toEqual([]);
  expect(matchPublicCards('用户运营', '重排', duties)).toEqual([]);
  expect(matchPublicCards('会计', '重排', duties)).toEqual([]);
  expect(matchPublicCards(title, '重排', duties + '浏览器渲染、前端组件、前端埋点')).toEqual([]);
});

test('a late-expanding section retains the best-matched card for its core duty', () => {
  const main = { title: '页面渲染指标', duties: ['优化交互延迟、LCP 和首屏性能'] };
  const neighbor = { title: '用户反馈', duties: ['收集首屏性能问题反馈'] };
  const siblings = [main, neighbor];
  expect(publicExercises('前端开发', neighbor, [], '', siblings)).toEqual([]);
  expect(publicExercises('前端开发', main, [], '', siblings)[0]?.publicCard.id).toBe(
    'frontend.render-metrics',
  );
});
