import { z } from 'zod';
import { internetRole } from './internet-role';

const dimensions = ['action', 'tradeoff', 'verification', 'recovery', 'handoff'] as const;
const angleSchema = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/u),
  family: z.string().min(1),
  dimension: z.enum(dimensions),
  prompt: z.string().min(12).max(160),
  version: z.number().int().positive(),
  source: z.literal('PrepLoop'),
  license: z.literal('project-original'),
});

export type InterviewLibraryAngle = z.infer<typeof angleSchema>;

type Collection = {
  family: string;
  roleTerms: readonly string[];
  dutyTerms: readonly string[];
  prompts: { [Dimension in (typeof dimensions)[number]]: string };
  versions?: Partial<Record<(typeof dimensions)[number], number>>;
};

const collections: readonly Collection[] = [
  {
    family: 'software',
    roleTerms: [
      '后端',
      '服务端',
      '软件工程',
      '软件开发',
      '软件研发',
      'backend',
      'back-end',
      'backend developer',
      'software engineer',
      'software developer',
      '全栈',
      'full stack',
      'full-stack',
    ],
    dutyTerms: ['数据库', '服务接口', '回调', '缓存', '事务', 'api', 'database'],
    prompts: {
      action: '新旧调用方需要同时工作时，先选一处接口行为说明怎样兼容。',
      tradeoff: '变更改善读取但恶化写入时，明确哪类用户操作优先得到保障。',
      verification: '从变更前后的请求中选择可比样本，确认影响是否局限在变更路径。',
      recovery: '前一个步骤成功，后一个步骤失败时，说明从哪份记录恢复。',
      handoff: '把正在影响用户的故障交班时，说明下一位如何定位到同一批请求。',
    },
  },
  {
    family: 'ai',
    roleTerms: [
      'ai 应用',
      'ai应用',
      'ai application',
      'agent engineer',
      '机器学习',
      '大模型',
      '智能体开发',
      'llm engineer',
      'machine learning',
    ],
    dutyTerms: [
      '检索增强',
      'rag',
      '检索重排',
      '召回重排',
      '向量召回',
      '知识库',
      '模型评估',
      '向量检索',
      '检索召回',
      '推理成本',
      '拒答策略',
      '工具调用',
      '检索排序',
      '模型推理',
    ],
    prompts: {
      action: '同类问题突然得不到可靠答案时，先选择一处链路检查是否还拿得到原资料。',
      tradeoff: '两种处理方式效果相近但等待时间不同，用一个服务目标决定适用范围。',
      verification: '整体回答质量提高但一类用户往下降时，说明如何用固定样例比较。',
      recovery: '资料更新后还能看到旧内容时，说明查哪份记录能区分旧数据留存与切换失败。',
      handoff: '把一次无法复现的模型错误交给另一位同事，保留一项对重现必需的输入条件。',
    },
  },
  {
    family: 'data',
    roleTerms: [
      '数据分析',
      '商业分析',
      '业务分析',
      'data analyst',
      'analytics engineer',
      'business intelligence',
    ],
    dutyTerms: ['分析报表', '统计口径', '漏斗', '实验分析', '仪表盘', 'dashboard'],
    prompts: {
      action: '同一个指标在两张报表中不同，先选择一个可以逐条核对的口径。',
      tradeoff: '结果要提前交付但一部分数据尚未齐全，决定先发布哪一段可比结果。',
      verification: '某次改动后指标增长，选择一组样本区分真实增长与人群构成变化。',
      recovery: '发现上周报告基于错误口径，决定先更正哪项会影响业务判断的结论。',
      handoff: '交付给接手报表的同事时，说明用哪项勾稽检查监测取数稳定性。',
    },
  },
  {
    family: 'product',
    roleTerms: [
      '产品经理',
      '产品负责人',
      '产品策划',
      '产品助理',
      '产品实习',
      '产品管理',
      'product manager',
      'product owner',
    ],
    dutyTerms: ['产品需求', '需求优先级', '用户调研', '产品迭代', 'roadmap'],
    prompts: {
      action: '两类用户反馈互相冲突时，先决定找谁补访以确定真实场景。',
      tradeoff: '交付时间固定且只能实现一个需求，说明哪条证据会改变优先级。',
      verification: '新版功能使用量高但支持请求增加，挑一项行为检查用户是否顺利完成任务。',
      recovery: '新流程对一小部分用户造成阻塞，决定临时保留什么路径并解释恢复条件。',
      handoff: '从定义需求转到交付时，说明让设计和研发统一理解的具体验收情形。',
    },
  },
  {
    family: 'support',
    roleTerms: ['客服', '客户成功', 'customer support', 'customer success', 'service desk'],
    dutyTerms: ['工单', '客户投诉', '客诉', '续约', '服务升级', 'escalation'],
    prompts: {
      action: '客户报告同一个问题再次出现，先问哪一项具体信息来判定是否同一事件。',
      tradeoff: '同时收到多件紧急请求时，选一项客户影响作为安排先后顺序的依据。',
      verification: '工单状态为完成，选择一项证据确认客户实际恢复使用。',
      recovery: '之前向客户承诺的处理时间赶不上时，决定先更新哪条信息。',
      handoff: '一件需要多个团队参与的投诉要升级，明确下一位接手者要做什么。',
    },
  },
  {
    family: 'design',
    roleTerms: ['设计师', '交互设计', '视觉设计', 'ux designer', 'product designer'],
    dutyTerms: ['界面设计', '可用性测试', '设计系统', '原型', '用户研究'],
    prompts: {
      action: '新用户中途停下来，选择一个具体动作观察是找不到入口还是看不懂下一步。',
      tradeoff: '熟练用户想少一步操作，新人需要更多提示，说明如何决定默认流程。',
      verification: '换版后点击更多但完成率不变，选择一项可用性证据确认解释。',
      recovery: '发布后发现一类设备无法完成关键操作，决定先提供哪一路绕行。',
      handoff: '在开发前挑一项容易漏掉的界面状态，说明实际如何验收。',
    },
  },
  {
    family: 'frontend',
    roleTerms: ['前端', '前端开发', '前端工程', 'frontend', 'front-end', 'web engineer'],
    dutyTerms: ['浏览器渲染', '页面重排', '首屏性能', '前端埋点', '前端组件'],
    prompts: {
      action: '首屏网络请求都已完成，用户仍要等两秒才能点按钮。你先打开哪段浏览器性能记录？',
      tradeoff: '视觉改版让移动首页加载变慢，运营要求按期发布。你会先延迟加载哪块内容？',
      verification: '下拉列表在低性能手机上卡顿。怎么确认优化后长列表滚动真的更流畅？',
      recovery: '表单保存成功但页面仍报错，用户反复提交。你会先调整哪一处交互来避免重复？',
      handoff: '一个通用组件更改了键盘焦点顺序。你会给接手同事留哪条验收场景？',
    },
  },
  {
    family: 'mobile',
    roleTerms: [
      '客户端开发',
      '移动开发',
      '移动端',
      'iOS 开发',
      '安卓开发',
      'android engineer',
      'ios engineer',
    ],
    dutyTerms: ['应用启动', '安卓适配', '后台切换', '推送权限'],
    prompts: {
      action: '客户端冷启动只在新系统版本变慢。你先按什么维度拆启动记录？',
      tradeoff: '旧版手机只有较少可用内存，新版首页需要预加载两个视频。你会把哪个加载动作推迟？',
      verification: '应用在弱网切回前台后恢复慢。哪个数据能证明修复覆盖了这个场景？',
      recovery: '应用更新时正在上传附件，升级后队列没有记录。优先从哪份本地状态恢复？',
      handoff: '接手同事无法复现一个只在锁屏后出现的问题。你优先交接哪条设备状态？',
    },
  },
  {
    family: 'test',
    roleTerms: [
      '软件测试',
      '测试开发',
      '测试工程师',
      '质量保障',
      'sdet',
      'qa engineer',
      'test engineer',
    ],
    dutyTerms: ['回归测试', '契约测试', '自动化测试', '端到端测试'],
    prompts: {
      action: '提交表单后提示成功但记录偶尔消失。你先在哪个边界补一条断言？',
      tradeoff: '上线前只剩半小时，覆盖率提示登录和付款都有未测分支。你会用哪条证据排测试优先级？',
      verification: '自动化用例偶发超时，开发认为环境不稳。选什么对照能区分应用故障与环境故障？',
      recovery: '并行跑用例时两个脚本改了同一条记录。你会先在哪一层隔离测试数据？',
      handoff: '一个线上问题需要特定账户状态才能复现。交给修复者前，你会保留哪条前置条件？',
    },
  },
  {
    family: 'sre',
    roleTerms: ['运维', '运维开发', '站点可靠性', 'sre', 'devops', '运维工程'],
    dutyTerms: ['值班告警', '服务容量', '线上监控', '服务降级'],
    prompts: {
      action: '请求响应突然变慢但 CPU 没变。第一张要看的图是什么？',
      tradeoff: '主地域有错误，备地域只能接一半流量。你会优先转移哪类请求？',
      verification: '告警已经消失但仍有人报告失败。用什么观察判断服务实际恢复？',
      recovery: '切流动作中途停止且有部分流量已过去。你从哪处状态确认该继续还是回撤？',
      handoff: '值班交接时某组告警仍暂时静默。下一班最需要看到哪段时效信息？',
    },
  },
  {
    family: 'platform',
    roleTerms: ['平台工程', '基础架构', '云原生开发', 'platform engineer'],
    dutyTerms: ['租户隔离', '服务配额', '构建平台', '控制面'],
    prompts: {
      action: '新租户一加入就触发共享构建队列拥堵。先按哪种工作负载拆分队列数据？',
      tradeoff: '两个应用争抢同一集群的扩容额度。什么条件可作为临时调整配额的依据？',
      verification: '共享组件更新后业务报错增加。选什么对照能判断是组件导致的？',
      recovery: '新控制面已接受配置但部分节点没应用。恢复发布时先看哪份状态？',
      handoff: '一套临时扩展策略要交给日常值班。哪条指标触发恢复默认策略？',
    },
  },
  {
    family: 'analytics',
    roleTerms: ['数据开发', '数据工程', '数仓开发', 'data engineer'],
    dutyTerms: ['数据血缘', '流式处理', '数据仓库', '增量同步'],
    prompts: {
      action: '次日报表少了一小时数据但任务显示成功。先核对哪张输入表的状态？',
      tradeoff: '事件流正在积压，报表时限迫近。你会优先追回哪个时间窗口？',
      verification: '修正去重规则后订单数下降。用什么抽样验证没有误删有效订单？',
      recovery: '重算昨天数据时任务在写目标表后退出。从什么状态确认能否安全重试？',
      handoff: '数据口径增加迟到事件的重算窗口。你会把哪个生效边界告诉下游？',
    },
  },
  {
    family: 'growth',
    roleTerms: ['用户增长', '增长运营', '增长产品', 'growth strategist'],
    dutyTerms: ['邀请裂变', '新用户激活', '留存实验', '召回策略'],
    prompts: {
      action: '邀请页访问量提高但完成邀请的人数没变。你从漏斗哪个位置开始定位？',
      tradeoff: '下周只能维护一条召回渠道。优先根据什么指标缩减投入？',
      verification: '新手任务上线后留存升高，但同期投放收缩。你选哪组人做比较？',
      recovery: '推送策略误把刚完成购买的用户纳入召回。第一步先修哪个受众条件？',
      handoff: '一个增长实验需要周末交给另一班观察。哪个变化需要明确写进停止规则？',
    },
  },
  {
    family: 'content',
    roleTerms: ['内容运营', '社区运营', '平台治理', 'community manager', 'content strategist'],
    dutyTerms: ['内容审核', '社区规则', '内容分发', '创作者生态'],
    prompts: {
      action: '新版话题页发帖多了，但重复帖开始挤占首页。你先查看哪项分布？',
      tradeoff: '社区审核人力有限，同时收到广告和用户举报。哪项影响决定队列顺序？',
      verification: '新分发机制增加发帖量但互动变少。用哪个对照衡量内容价值？',
      recovery: '规则更新后有些旧帖子被意外下架。从哪批记录开始排查？',
      handoff: '社区更换争议处理流程。交接时哪条边界案例最值得写进手册？',
    },
  },
  {
    family: 'ecommerce',
    roleTerms: ['电商运营', '商家运营', '商品产品', 'marketplace manager'],
    dutyTerms: ['商品详情页', '商家平台', '活动价', '优惠券核销'],
    prompts: {
      action: '商品详情浏览增加但购物车转化下降，第一步查哪段路径？',
      tradeoff: '平台活动预算只能覆盖一类商户。你选择哪项表现作为报名条件？',
      verification: '缩短结算流程后订单增加但退款也增加。哪个比较能区分增量是否有效？',
      recovery: '活动价格和结算价格不一致时，先处理哪批用户？',
      handoff: '一个商家展示问题周末可能复发。交接记录要留下哪个筛选条件？',
    },
  },
  {
    family: 'ads',
    roleTerms: ['广告投放', '广告优化', '商业化产品', 'ads optimization'],
    dutyTerms: ['广告归因', '竞价策略', '预算消耗', '广告转化'],
    prompts: {
      action: '点击率上升同时获客成本增加。你会先按什么维度切分投放数据？',
      tradeoff: '预算要在新渠道探索和现有渠道稳定转化之间分，优先看什么证据？',
      verification: '改了归因窗口后转化量显著上升。你怎么核实实际成交是否同步上升？',
      recovery: '监测事件延迟上报导致自动出价持续降低。先从哪条反馈信号判断是否需要停用调整？',
      handoff: '投放从总部转给区域团队。你会交接哪条预算触发条件？',
    },
  },
  {
    family: 'payments',
    roleTerms: ['支付产品', '支付运营', '支付研发', 'payments engineer'],
    dutyTerms: ['渠道结算', '支付路由', '支付成功率', '交易对账'],
    prompts: {
      action: '渠道显示扣款成功但订单没更新。从哪个交易标识开始核对？',
      tradeoff: '两个渠道一个成本低一个失败少。什么条件触发交易路由切换？',
      verification: '新版支付页订单成功率上升。哪个分组能确认没有漏计未回跳的用户？',
      recovery: '支付渠道返回超时且用户再次点击付款。先查哪份状态判断能否重试？',
      handoff: '对账差异需要隔夜调查。交接缺哪个匹配字段最容易重新走一遍排查？',
    },
  },
  {
    family: 'cloudsales',
    roleTerms: [
      '云计算售前',
      '技术售前',
      '解决方案工程师',
      'solutions engineer',
      'solutions architect',
    ],
    dutyTerms: ['云服务选型', '技术验证', 'poc', '客户上云'],
    prompts: {
      action: '客户说需要低延迟却没有明确服务场景。你先要求哪项工作负载信息？',
      tradeoff: '上线期限临近，两套云方案一个省钱一个迁移成本低。问哪条约束来排序？',
      verification: '试用客户说迁移完成。用哪项验证确认他真正跑过正式流量？',
      recovery: '演示环境流量打满而合同验收还在进行。你先从哪里核对环境是否符合测试条件？',
      handoff: '客户交给实施团队继续验证。哪项验收口径最容易在交接时丢失？',
    },
  },
  {
    family: 'gamedev',
    roleTerms: [
      '游戏开发',
      '游戏客户端',
      '游戏客户端开发',
      '游戏服务端',
      '游戏后端',
      '游戏策划',
      'game developer',
      'game designer',
    ],
    dutyTerms: ['游戏服务器', '帧率', '游戏经济', '匹配机制'],
    prompts: {
      action: '多人对局中画面流畅但动作间歇回退。优先检查哪一类同步记录？',
      tradeoff: '排位匹配时间过长，降低匹配分限制可能让对局差距变大。调节时先看哪类玩家的体验？',
      verification: '活动奖励上线后留存上升。哪组玩家适合用来判断是否由奖励推动？',
      recovery: '服务器补发奖励途中重启。你从哪条数据核对是否还有玩家需要补发？',
      handoff: '一个特定地图偶发帧率突降。你交给接手团队哪项复现场景？',
    },
  },
  {
    family: 'operations',
    roleTerms: ['运营', '活动策划', '增长经理', 'marketing', 'growth manager', 'campaign manager'],
    dutyTerms: ['活动运营', '投放', '用户增长', '渠道转化', '留存', '转化率'],
    prompts: {
      action: '活动触达达标但参与低，选一个环节核对用户在哪一步离开。',
      tradeoff: '预算只够支持两个渠道之一，说明你会用哪个结果决定先保哪一个。',
      verification: '活动期间成交变多，比较一组可比人群以排除同时发生的渠道变化。',
      recovery: '活动页信息有误且已有用户报名，先决定如何处理受影响的用户。',
      handoff: '把活动交给现场团队时，说明用什么条件触发临时调整。',
    },
  },
  {
    family: 'internet',
    roleTerms: [],
    dutyTerms: [],
    prompts: {
      action: '用户说线上功能不能用，监控没有异常。你先补哪项信息来定位受影响范围？',
      tradeoff: '数字产品新功能和旧流程共用一个入口。你会按什么条件安排切换顺序？',
      verification: '上线后总体完成率提高，老用户却投诉难用。你会看哪组行为找差异？',
      recovery: '一批用户走到线上流程中途时页面更新。你先核对哪份状态来决定如何恢复？',
      handoff: '线上问题交给另一团队处理。你会留下哪项信息让对方找到同一次操作？',
    },
  },
];

export const interviewLibraryAngles = collections.flatMap(({ family, prompts, versions }) =>
  dimensions.map((dimension) =>
    angleSchema.parse({
      id: family + '-' + dimension,
      family,
      dimension,
      prompt: prompts[dimension],
      source: 'PrepLoop',
      version: versions?.[dimension] ?? 1,
      license: 'project-original',
    }),
  ),
);

function normalize(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
}

function matches(text: string, keyword: string) {
  const term = normalize(keyword);
  if (!/^[a-z0-9 .-]+$/u.test(term)) return text.includes(term);
  const parts = term.split(/ +/u).map((part) => part.replace(/[.]/gu, '\\.'));
  const pattern = parts.join('[ -]+');
  return new RegExp('(?:^|[^a-z0-9])' + pattern + '(?:$|[^a-z0-9])', 'u').test(text);
}

export const handoffQuestion =
  /交接班|交班|接班(?:人|时)|下一班|值班交接|交接(?:记录|给同事|清单)|交给(?:下一位|接手人)|换班(?:时|前|后)|shift handover|handover to (?:the )?next shift/iu;

const shiftWork = /值守|轮班|倒班|夜班|值班|当班|交班|换班|交接班|handover|on[- ]?call|shift/iu;

export function canAskHandoff(roleName: string, duty: string) {
  const role = normalize(roleName);
  if (/值班专项|on[- ]?call specialist|shift operator/iu.test(role)) return true;

  const dedicatedShiftRole =
    /(?:(?:轮班|倒班|值守|值班|夜班).{0,8}(?:运维|sre|监控)|(?:运维|sre|监控).{0,8}(?:轮班|倒班|夜班|值守))/iu.test(
      role,
    );
  const isReliabilityRole = interviewFamily(role, '') === 'sre';
  return normalize(duty)
    .split(/[。；;，,]/u)
    .some((part) => {
      if (
        !shiftWork.test(part) ||
        /可选|偶尔|协助|配合|参与|轮值|无需|不负责|非主要|辅助|incidental|optional/iu.test(part)
      ) {
        return false;
      }
      const primaryShiftDuty =
        /(?:核心|主要|专职|专岗).{0,18}(?:值守|轮班|倒班|夜班|值班|交接班)|负责.{0,10}(?:7[×x*]24|24[×x*]7|全天).{0,10}(?:值守|轮班|值班)|(?:轮班|倒班|夜班|值守).{0,10}(?:交接|告警处置)|(?:primary|dedicated).{0,20}(?:shift|on[- ]?call)/iu.test(
          part,
        );
      return dedicatedShiftRole || (isReliabilityRole && primaryShiftDuty);
    });
}

// Broad engineering titles can coexist with an explicit specialty in the same title.
const broadSoftwareTitle = /^(?:软件工程|软件开发|软件研发|software engineer|software developer)$/u;

// Only verified JD excerpts may disambiguate an otherwise unclassified title.
// A single buzzword or unrelated résumé expertise is insufficient.
export function publicFamily(roleName: string, jobDescription: string) {
  const explicit = interviewFamily(roleName, '');
  if (explicit || !jobDescription || internetRole(roleName) === 'outside') return explicit;
  const text = normalize(jobDescription);
  const families = collections.filter(
    (c) => c.dutyTerms.filter((t) => matches(text, t)).length >= 2,
  );
  return families.length === 1 ? families[0]!.family : undefined;
}

/**
 * Returns matched internet role families for a title.
 * Compound dual-track titles (e.g. "Java 后端 / AI 应用开发", "后端与 AI 应用", "AI 应用后端研发")
 * match all joined internet families; single titles preserve `publicFamily` precision so domain
 * modifiers (e.g. "广告投放视觉设计师") never cross role boundaries.
 */
export function publicFamilies(roleName: string, jobDescription: string): string[] {
  const role = normalize(roleName);
  if (internetRole(role) === 'outside') return [];
  const parts = role
    .split(/[/+、，,&]|(?:\s+and\s+)|(?:与|和|及|兼)/iu)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length > 1) {
    const joined = [
      ...new Set(
        parts.flatMap((part) => {
          const fam = interviewFamily(part, '');
          return fam ? [fam] : [];
        }),
      ),
    ];
    if (joined.length > 0) return joined;
  }
  const hasSoftware = collections
    .find((c) => c.family === 'software')
    ?.roleTerms.some((term) => matches(role, term));
  const hasAi = collections
    .find((c) => c.family === 'ai')
    ?.roleTerms.some((term) => matches(role, term));
  if (hasSoftware && hasAi) return ['software', 'ai'];
  const fallback = publicFamily(roleName, jobDescription);
  return fallback ? [fallback] : [];
}

export function interviewFamily(roleName: string, duty: string) {
  const role = normalize(roleName);
  if (internetRole(role) === 'outside') return undefined;
  const scope = normalize(duty);
  const scores = collections.map((collection) => {
    const terms = collection.roleTerms.filter((term) => matches(role, term));
    return {
      family: collection.family,
      specificity: Math.max(
        0,
        ...terms.map((term) => (broadSoftwareTitle.test(term) ? 1 : normalize(term).length)),
      ),
      matches: terms.length,
      byDuty: collection.dutyTerms.filter((term) => matches(scope, term)).length,
    };
  });
  return scores
    .filter((score) => score.specificity || score.byDuty)
    .sort(
      (a, b) => b.specificity - a.specificity || b.matches - a.matches || b.byDuty - a.byDuty,
    )[0]?.family;
}

export function selectInterviewLibraryAngles(input: {
  roleName: string;
  duty: string;
  skill?: string;
  usedIds?: readonly string[];
  limit?: number;
}): InterviewLibraryAngle[] {
  const used = new Set(input.usedIds);
  const family = interviewFamily(input.roleName, input.duty + ' ' + (input.skill ?? ''));
  const limit = Math.max(0, Math.min(10, Math.trunc(input.limit ?? 3)));
  return [
    ...interviewLibraryAngles.filter((angle) => angle.family === family),
    ...interviewLibraryAngles.filter((angle) => angle.family === 'internet'),
  ]
    .filter(
      (angle) =>
        !used.has(angle.id) &&
        (angle.dimension !== 'handoff' || canAskHandoff(input.roleName, input.duty)),
    )
    .slice(0, limit);
}
