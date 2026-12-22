import { z } from 'zod';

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
    roleTerms: ['后端', '软件工程', 'backend', 'software engineer', '全栈', 'full stack'],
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
      'ai application',
      'agent engineer',
      '机器学习',
      '大模型',
      'machine learning',
    ],
    dutyTerms: ['检索增强', 'rag', '重排', '向量召回', '知识库', '模型评估'],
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
    roleTerms: ['数据分析', '分析师', 'data analyst', 'analytics', 'business intelligence'],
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
    roleTerms: ['产品经理', '产品管理', 'product manager', 'product owner'],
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
    family: 'supply',
    roleTerms: ['供应链', '物流', 'supply chain', 'logistics'],
    dutyTerms: ['库存周转', '供应商', '到货', '交期', '仓储', '库存盘点'],
    prompts: {
      action: '库存记录与盘点结果不一致，选择一段货物流转先去核对。',
      tradeoff: '常用供应商交货推迟，说明何时改用交付更快且成本更高的备选方案。',
      verification: '引入新供应商后，选择一个业务指标核实稳定性是否符合事前要求。',
      recovery: '一批到货未通过验收但下游等料，决定先隔离什么以及如何安排替补。',
      handoff: '临近下班仍有一批货去向待查，说明下一班如何接着追踪。',
    },
  },
  {
    family: 'quality',
    roleTerms: ['质检', '质量工程', '检验员', '实验室', 'quality analyst', 'lab technician'],
    dutyTerms: ['抽检', '复检', '仪器校准', '质控', '采样', '样品检验'],
    prompts: {
      action: '同批样本结果分布突然变宽，先选一个测量环节排除操作差异。',
      tradeoff: '需要当天反馈但复检还未完成，决定可以先报告哪些结论。',
      verification: '操作改动后结果更稳定，挑一项信息检查是否只来自样本变化。',
      recovery: '核对发现设备校验过期，说明怎样确定需要重新检查的记录范围。',
      handoff: '把异常样品交给另一班，说明要保存什么才能定位到同一次操作。',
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
    family: 'finance',
    roleTerms: ['财务', '会计', '审计', 'finance', 'accountant', 'auditor'],
    dutyTerms: ['凭证', '账龄', '结账', '入账审核', '报销审核', '月结'],
    prompts: {
      action: '总账和明细不一致时，选一组单据定位差异首次出现的位置。',
      tradeoff: '结账期限将至且缺一项来源凭证，说明现阶段能确认哪部分结果。',
      verification: '一项费用突然下降，选一份独立记录检查是实际下降还是分类变化。',
      recovery: '发现上报的金额需要更正，决定先核实哪些已使用该数值的下游记录。',
      handoff: '一项余额仍待外部确认，说明下次跟进如何判断是否已经满足结项条件。',
    },
  },
  {
    family: 'recruiting',
    roleTerms: ['招聘专员', '招聘经理', '人才招聘', 'recruiter', 'talent acquisition'],
    dutyTerms: ['人才寻访', '候选人筛选', '面试排期', '招聘漏斗', '职位发布'],
    prompts: {
      action:
        '岗位收到不少简历，但首轮通过率很低。请选一个职位要求，与用人经理核对它是不是硬条件。',
      tradeoff:
        '同一名候选人两天内要答复另一家公司，关键面试官出差。你先改面试安排，还是争取延长候选人考虑时间？',
      verification:
        '两条招聘渠道收到的简历数量差得很多。用哪一个环节的记录决定下月继续投哪条渠道？',
      recovery: '有候选人进会议后才发现时间写错了。先决定怎样给当天受影响的人重新排期。',
      handoff: '候选人交给同事安排终面，薪资范围有一处还没确认。交接时标明哪一步需要暂停等待答复。',
    },
  },
  {
    family: 'sales',
    roleTerms: ['销售', '客户经理', 'sales', 'account executive', 'business development'],
    dutyTerms: ['销售线索', '商机跟进', '客户拜访', '报价', '渠道开发', '签单'],
    prompts: {
      action: '客户的试用即将结束，使用人满意但采购没有表态。你接下来约谁谈？',
      tradeoff: '客户只接受打折，而你的授权低于对方要求。你打算调整报价的哪一项条件？',
      verification: '客户口头表示这周会签单。你要确认哪个进展，才会把订单放进当月预测？',
      recovery: '答应客户的交货日无法满足，后续批次也还没排定。你先给出哪种替代安排？',
      handoff: '一笔新单已签，客户邮件里另有一项交付要求。移交前你要确认由哪个团队接下来处理？',
    },
  },
  {
    family: 'education',
    roleTerms: ['教师', '教务', '课程顾问', 'teacher', 'education coordinator', 'instructor'],
    dutyTerms: ['备课', '授课', '作业批改', '排课', '学习反馈', '班级管理'],
    prompts: {
      action: '学生能背出公式，却做错了所有换一种问法的题。下一节课你先让他们做什么？',
      tradeoff: '课程还有一周就要结课，部分学生仍缺一项基础知识。你决定先压缩哪段计划内容？',
      verification:
        '上完一节补习课之后，大部分学生的同题得分提高了。用哪种新任务检查他们是否真的会了？',
      recovery: '距离上课五分钟，原定教室不能用。你会怎样安排学生先开始做今天的任务？',
      handoff: '另一位老师临时接手下一节课。你挑哪一份课堂记录交给他，方便判断从哪里继续？',
    },
  },
  {
    family: 'purchasing',
    roleTerms: ['采购专员', '采购经理', '采购', 'purchasing', 'buyer', 'procurement'],
    dutyTerms: ['供应商准入', '询价', '比价', '采购合同', '招标', '报价审核'],
    prompts: {
      action: '供应商提交的两份报价一个含运输，一个按到厂自提计价。你先让哪一项条件统一后再比价？',
      tradeoff: '报价最低的一家把保修缩短，其余条款相同。你选择签哪一家，需要哪条成本信息？',
      verification:
        '新供应商小批试产已经通过。正式把大单给它前，你要再看哪一项承诺的实际兑现情况？',
      recovery: '采购申请已获批，签约前供方把最小订购量提高到原来的两倍。你先暂停哪个动作？',
      handoff: '框架合同敲定后交给下单同事，合同中的优惠受数量限制。哪条规则必须和合同一起交给他？',
    },
  },
  {
    family: 'administration',
    roleTerms: ['行政专员', '行政经理', '办公室助理', 'administrative assistant', 'office manager'],
    dutyTerms: ['会议统筹', '会议室', '访客登记', '场地预订', '办公物资', '用印'],
    prompts: {
      action: '来访团队临时增加人数，会议室坐不下。你先更换场地，还是改成分组接待？',
      tradeoff: '两场会议都申请同一个有远程设备的房间。你按哪项具体需求决定优先给谁？',
      verification: '换了访客登记方式，前台说排队变短。你采哪段记录，才能跟原来公平比较？',
      recovery: '借用的公司设备未按约归还，下一场活动也要用。你先联系哪一个责任人决定能否调配？',
      handoff:
        '活动审批已通过，餐饮人数还有一组没反馈。离岗前把哪项截止时间和确认动作交给接班同事？',
    },
  },
  {
    family: 'translation',
    roleTerms: ['翻译', '本地化', '口译', 'translator', 'interpreter', 'localization'],
    dutyTerms: ['术语表', '译文', '译审', '双语校对', '字幕翻译', '口译交付'],
    prompts: {
      action: '同一产品的官网和说明书把一个按钮译成了两个名称。你先以哪份材料确定当前版本的名称？',
      tradeoff: '新译名更自然，旧译名已出现在许多培训材料里。你根据哪项影响决定是否统一改名？',
      verification:
        '译文没有错字，客服却说读者常误解一条操作说明。你找谁按译文做一次，观察哪一步？',
      recovery: '译稿已进入排版，发现原文换了一个关键条件。你先通知谁暂停哪一份输出？',
      handoff: '文章后来由另一位译者接手。你在术语说明里记下哪一项暂定选择和核对它的来源？',
    },
  },
  {
    family: 'media',
    roleTerms: ['媒体', '记者', '制片', '节目编导', '编辑', 'reporter', 'producer', 'editor'],
    dutyTerms: ['采访', '审稿', '发布排期', '采编', '素材版权', '稿件校对'],
    prompts: {
      action: '两位受访者记得不同的日期，你要发一条时间线。先找哪份能独立核对日期的记录？',
      tradeoff: '发布窗口将过，一句关键引语还没确认。你会先发已核实的部分，还是整体推迟？',
      verification:
        '短片播放量比上一条高，但受众来源变了。你用哪项可比数据判断内容是否更能留住观众？',
      recovery: '已发表的稿件把一处头衔写错了，你决定在页面什么位置说明更正？',
      handoff: '节目交给后期制作时，某段镜头只能用于内部预览。你在素材清单里如何标明它的使用范围？',
    },
  },
  {
    family: 'retail',
    roleTerms: ['店长', '门店管理', '零售管培', 'store manager', 'retail supervisor'],
    dutyTerms: ['门店排班', '店员', '排队结账', '货架陈列', '促销告示', '闭店交接'],
    prompts: {
      action: '排队人数变多，两名店员正在补货。你先调谁来收银，留谁把必需商品补齐？',
      tradeoff: '周末只有一处主通道陈列位，两款商品一款销量高、一款库存压力大。你把位置给哪款？',
      verification: '换了陈列之后销量增加，可同一周刚好打折。你会参照哪一组门店判断陈列的效果？',
      recovery: '店里张贴的活动价和收银系统价格不一致，多位顾客正在等待。你先怎么处理眼前这一单？',
      handoff:
        '闭店前还有一单线上自提没人领取。你记录哪项取货状态，方便早班决定继续保留还是按流程退回？',
    },
  },
  {
    family: 'manufacturing',
    roleTerms: [
      '制造',
      '工艺工程师',
      '生产主管',
      'manufacturing',
      'production supervisor',
      'process engineer',
    ],
    dutyTerms: ['产线', '换线', '工序', '生产节拍', '停机', '设备换型'],
    prompts: {
      action: '换线后第一件的尺寸偏离，但上一步半成品合格。你先在哪道工序核对设置？',
      tradeoff: '重启产线会赶上订单截点，负责人还没有确认设备状态。你决定哪项条件满足后才重启？',
      verification: '改了一个工序后节拍加快，你看哪一段良率记录确认下游没有增加返工？',
      recovery: '一台设备发现间歇故障，上一批已送去下一道工序。你先把哪一段批次隔离待查？',
      handoff: '你临时调整了机器参数，下一班准备换回原量产型号。交接时标明哪项参数要先恢复？',
    },
  },
  {
    family: 'dispatch',
    roleTerms: ['运输调度', '车队调度', '配送调度', 'dispatcher', 'transport coordinator'],
    dutyTerms: ['派车', '配送异常', '签收回单', '运单', '路线调度', '时间窗'],
    prompts: {
      action: '司机报告前方道路封闭，车里两票货有不同卸货时间窗。你先调整哪一站？',
      tradeoff: '两台车的装载余量都不够装新增订单，其中一单允许次日到。你先拆哪张运单的计划？',
      verification: '系统显示已签收，客户说没有收到。你先核对回单的哪项信息确认实际交接地点？',
      recovery: '一车到站后发现无法入场，原预约时段已经过了。你联系谁确定下一次可卸货的时间？',
      handoff: '夜班接手一单延误货物。你标出哪一个承诺的最晚时点，方便接班人决定是否重派车？',
    },
  },
  {
    family: 'general',
    roleTerms: [],
    dutyTerms: [],
    prompts: {
      action: '围绕这项职责选择一个实际决定，说明本人做的第一步以及使用了哪份信息。',
      tradeoff: '为这项职责给出两个现实可行的选择，引入一个会改变先后顺序的条件。',
      verification: '针对一个听起来成功的结果，请对方挑一项独立证据确认实际效果。',
      recovery: '从这项职责中选一个前后相连的步骤，确认前一步完成但后一步中断时由谁恢复。',
      handoff: '围绕一次具体交接，确认接手者能据哪项记录继续做决定。',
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

function matches(text: string, term: string) {
  return /^[a-z ]+$/u.test(term)
    ? new RegExp('(?:^|[^a-z0-9])' + term + '(?:$|[^a-z0-9])', 'u').test(text)
    : text.includes(term);
}

export function selectInterviewLibraryAngles(input: {
  roleName: string;
  duty: string;
  skill?: string;
  usedIds?: readonly string[];
  limit?: number;
}): InterviewLibraryAngle[] {
  const used = new Set(input.usedIds);
  const role = normalize(input.roleName);
  const duty = normalize(input.duty + ' ' + (input.skill ?? ''));
  const family = collections
    .map((collection) => ({
      family: collection.family,
      score:
        collection.roleTerms.filter((term) => matches(role, term)).length * 3 +
        collection.dutyTerms.filter((term) => matches(duty, term)).length * 2,
    }))
    .sort((a, b) => b.score - a.score)
    .find(({ score }) => score > 0)?.family;
  const limit = Math.max(0, Math.min(10, Math.trunc(input.limit ?? 3)));
  return [
    ...interviewLibraryAngles.filter((angle) => angle.family === family),
    ...interviewLibraryAngles.filter((angle) => angle.family === 'general'),
  ]
    .filter((angle) => !used.has(angle.id))
    .slice(0, limit);
}
