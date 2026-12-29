import { expect, test } from 'vitest';
import { publicCards } from './public-bank';
import { publicBankFamilies } from './public-card';
import { growthTargets } from './practice-growth';
import { selectInterviewLibraryAngles } from './interview-library';
import {
  attachPublicEvidence,
  matchPublicCards,
  publicExercises,
  roleFoundationExercises,
  canAskHandoff,
  inferFormat,
} from './interview-depth';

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
test('an eligible card provides oral foundation by default and optional hands-on practice only when enabled', () => {
  const spec = { title: '联合索引', duties: ['优化联合索引'] };
  const oralOnly = publicExercises('后端工程师', spec, []);
  expect(oralOnly.map((t) => t.format)).toEqual(['foundation']);
  expect(publicExercises('后端工程师', spec, oralOnly)).toEqual([]);

  const withTasks = publicExercises('后端工程师', spec, [], '', [], { includeTasks: true });
  expect(withTasks.map((t) => t.format)).toEqual(['foundation', 'task']);
  expect(withTasks[0]!.criteria).not.toEqual(withTasks[1]!.criteria);
  expect(publicExercises('后端工程师', spec, withTasks, '', [], { includeTasks: true })).toEqual(
    [],
  );
  expect(inferFormat('写出一个计算留存率的 SQL 查询。')).toBe('task');
  expect(inferFormat('为什么要先确定分母？')).toBe('foundation');
});

test('compound dual-track internet titles cover public cards from both directions', () => {
  const role = 'Java 后端开发实习生 / AI 应用开发实习生';
  expect(matchPublicCards(role, '缓存失效与一致性').some((c) => c.family === 'software')).toBe(
    true,
  );
  expect(matchPublicCards(role, 'RAG 检索增强与上下文窗口').some((c) => c.family === 'ai')).toBe(
    true,
  );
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

test('dynamic evidence requires a uniquely supported concept in the question itself', () => {
  const match = (role: string, duty: string, title: string, exercise: string) =>
    attachPublicEvidence(role, duty, { title, exercise }, '涉及联合索引、访谈与事件循环')?.id;
  expect(match('前端开发', '分析事件循环', '事件循环调度', '事件循环会先取哪个队列？')).toBe(
    'frontend.event-loop',
  );
  expect(match('前端开发', '页面性能', '布局', '怎样处理回流？')).toBeUndefined();
  expect(match('前端开发', '事件循环', '事件循环', '上一份工作做了什么？')).toBeUndefined();
  expect(match('后端开发', '数据检索', '联合索引排序', '联合索引的顺序怎么确定？')).toBe(
    'software.compound-index',
  );
  expect(match('产品经理', '调研用户需求', '访谈', '访谈时怎么避免引导？')).toBe(
    'product.user-need',
  );
  expect(match('产品经理', '数据库', '联合索引', '联合索引怎么设计？')).toBeUndefined();
  expect(match('AI 应用开发', '知识库检索召回', '命中后重排', '重排后怎么检查相关性？')).toBe(
    'ai.reranking',
  );
  expect(
    match('AI 应用开发', '处理工作流', '重排班次', '重排班次时如何确保轮换？'),
  ).toBeUndefined();
  expect(
    match(
      'AI 应用开发',
      'RAG 检索',
      '智能助手工具审批',
      '系统已有向量检索，用户批准前怎样锁定工具参数？',
    ),
  ).toBeUndefined();
  expect(
    match(
      'AI 应用开发',
      '维护文档版本和权限',
      '文档版本控制',
      '仅有文档版本更新日志，怎么判断是数据库慢还是模型慢？',
    ),
  ).toBeUndefined();
  expect(match('后端开发', '优化慢查询', '慢查询', '如何排查慢查询？')).toBeUndefined();
  expect(
    match('前端开发', '请求取消和事件循环', '请求取消和事件循环', '事件循环与请求取消有什么联系？'),
  ).toBeUndefined();
});

test('every public specialty can reach its own material without crossing a role boundary', () => {
  const roles: Record<(typeof publicBankFamilies)[number], string> = {
    software: '后端开发',
    ai: 'AI 应用开发',
    frontend: '前端开发',
    data: '数据分析师',
    product: '产品经理',
    operations: '运营',
    sre: '运维开发',
    support: '客户成功',
    design: '交互设计师',
    mobile: '移动端开发',
    test: '测试开发',
    platform: '平台工程师',
    analytics: '数据工程师',
    growth: '用户增长',
    content: '社区运营',
    ecommerce: '电商运营',
    ads: '广告投放',
    payments: '支付研发',
    cloudsales: '云计算售前',
    gamedev: '游戏客户端开发',
  };
  for (const family of publicBankFamilies) {
    const cards = publicCards.filter((card) => card.family === family);
    expect(cards.length, family).toBeGreaterThan(0);
    for (const card of cards) {
      const query = card.terms.join(' ');
      expect(
        matchPublicCards(roles[family], query).map((c) => c.id),
        card.id,
      ).toContain(card.id);
      expect(matchPublicCards('会计师', query)).toEqual([]);
    }
  }
});

test('adds independent role foundations without using unrelated tools from the résumé', () => {
  const jd = '维护企业内部服务，优化响应时间。';
  const basics = roleFoundationExercises('后端开发', jd, []);
  expect(basics).toHaveLength(2);
  expect(basics[0]).toMatchObject({ format: 'foundation', duty: basics[0]!.publicCard.title });
  expect(basics[0]!.publicCard.family).toBe('software');
  expect(basics[0]!.publicCard.id).not.toMatch(/redis|java|jvm|hashmap/u);
  expect(basics[0]!.exercise).toBe(basics[0]!.publicCard.foundation);
  expect(roleFoundationExercises('后端开发', jd, basics)).toEqual([]);
  expect(roleFoundationExercises('会计师', jd, [])).toEqual([]);
  expect(roleFoundationExercises('工具优化岗', '处理报表和接口', [])).toEqual([]);
  expect(roleFoundationExercises('前端开发', '', [])).toEqual([]);
});

test('a role default supplements several specialties and does not assume a specific stack', () => {
  for (const [role, family] of [
    ['前端开发', 'frontend'],
    ['AI 应用开发', 'ai'],
    ['产品经理', 'product'],
    ['运维开发', 'sre'],
    ['数据分析师', 'data'],
    ['客户成功', 'support'],
  ]) {
    const basics = roleFoundationExercises(role!, '改善线上服务，定期核对效果。', []);
    expect(basics[0]?.publicCard.family).toBe(family);
  }
  // A shared family does not license inferring an engine, mobile platform or gameplay responsibility.
  expect(roleFoundationExercises('游戏策划', '规划任务剧情及角色设定', [])).toEqual([]);
  expect(roleFoundationExercises('iOS 移动端开发', '维护购物车页面', [])).toEqual([]);
});

test('specific compatible JD evidence can pick a topic without adding a repeated foundation', () => {
  const jd = '负责事件循环相关调度、优化微任务和组件设计。';
  const [foundation] = roleFoundationExercises('前端开发', jd, []);
  expect(foundation?.publicCard.id).toBe('frontend.event-loop');
  expect(
    roleFoundationExercises('前端开发', jd, [foundation!]).map((t) => t.publicCard.id),
  ).toEqual(['frontend.request-abort']);
  expect(roleFoundationExercises('前端开发', 'Chrome 扩展上架', [])).toHaveLength(2);
});

test('language and framework names in optional or explicitly excluded duties cannot seed a default', () => {
  const matching = roleFoundationExercises('前端开发', '负责 Vue 响应式与依赖收集。', []);
  const excluded = roleFoundationExercises(
    '前端开发',
    '维护营销页面。加分项：Vue 响应式。工作不涉及 React 组件状态。',
    [],
  );
  expect(matching[0]?.publicCard.id).toBe('frontend.vue-reactivity');
  expect(excluded[0]?.publicCard.id).toBe('frontend.event-loop');
});

test('related context can recover a concept without selecting a card on a shared word', () => {
  const role = 'AI 应用开发';
  const unrelated = '负责离线知识库体验。生成广告报表并分析广告系统的响应延迟。管理网站后台权限。';
  expect(roleFoundationExercises(role, unrelated, []).map((t) => t.publicCard.id)).not.toContain(
    'ai.trace-latency',
  );
  expect(roleFoundationExercises(role, unrelated, []).map((t) => t.publicCard.id)).not.toContain(
    'ai.retrieval-permission',
  );
  const relevant = '限制知识库文档读权限。监控知识问答服务生成响应所需的时间和链路延迟。';
  expect(roleFoundationExercises(role, relevant, []).map((t) => t.publicCard.id)).toEqual(
    expect.arrayContaining(['ai.retrieval-permission', 'ai.trace-latency']),
  );
});
