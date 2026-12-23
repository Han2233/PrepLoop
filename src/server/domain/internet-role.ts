// A signal about a target, never the former occupations or tools listed in a resume.
// Ambiguous work is routed to the planner with the actual job duties.
export type RoleSignal = 'internet' | 'outside' | 'unknown';

const roleSignals = [
  /后端|前端|服务端|程序员|全栈|客户端开发|软件(?:开发|研发|工程|测试|架构)|算法(?:研究|岗|实习|工程)|平台工程|测试开发|测试工程师|站点可靠性|云(?:平台|计算|原生|服务)|运维(?:岗|工程|开发)|基础架构|移动(?:端|开发)|游戏(?:开发|策划|设计|运营|引擎)|信息安全|网络安全|安全研发/u,
  /(?:java|golang|python|c\+\+|go|安卓|android|ios|web|node\.?js|php|rust|机器学习|深度学习|大模型|ai|人工智能|智能体|agent|推荐|搜索)(?:方向|应用)?(?:开发|研发|工程|算法|产品|岗位|面试|应用开发)|大模型|智能体开发|机器学习/u,
  /数据(?:分析|科学|工程|平台|开发|挖掘|产品|治理)|数仓|商业分析师|产品(?:经理|运营|助理|实习|分析)|(?:互联网|数字|在线|b端|c端|用户体验|交互|界面|ui|ux)(?:产品)?设计|用户研究|用户增长|(?:平台|电商|社区|内容|新媒体|用户|策略|增长|流量|直播|社群|网络|游戏|线上|互联网|商家)运营|电商产品|内容安全|社交平台|支付开发|广告(?:投放|优化|算法|平台)|互联网(?:岗位|面试|产品)|saas/u,
  /\b(?:front[ -]?end|back[ -]?end|full[ -]?stack|android|ios|sre|devops|mlops|saas|ux|ui|sdet|llm|data (?:analyst|scientist|engineer)|product (?:manager|owner|designer)|site reliability|platform engineer|cloud engineer|machine learning|software (?:engineer|developer|tester)|game developer)\b/u,
];
const outsideRole =
  /烘焙师|咖啡师|配音导演|酒店前台|门店(?:店长|运营|主管|经理)|幼[儿稚]园|教师|护士|兽医|厨师|餐厅经理|采购专员|仓库管理员|会务主管|建筑设计师|室内设计师|服装设计师|财务会计|^会计$|会计师|会计岗|财务专员|互联网公司(?:的)?(?:hr|人事|财务|行政|保安|前台)|行政(?:助理|专员|经理|主管)|人力资源(?:专员|经理)|招聘专员|\b(?:barista|chef|coffee roaster|accountant|nurse|teacher|receptionist)\b/u;

export function internetRole(text: string): RoleSignal {
  const heading = text
    .normalize('NFKC')
    .toLowerCase()
    .trim()
    .split(/[\n。；;]/u, 1)[0]!
    .slice(0, 160);
  const goal = heading
    .split(/转行做|转岗到|转做|目标岗位:|应聘|求职意向:/u)
    .at(-1)!
    .replace(/\s+/gu, ' ')
    .trim();
  const compact = goal.replace(/\s/gu, '');
  // A role at a tech company is not necessarily a digital-product job.
  if (outsideRole.test(goal) || outsideRole.test(compact)) {
    // 'A platform for teachers' can describe the audience of a software job.
    if (
      /(?:平台|系统|软件|应用|数字产品|小程序|工具|网站|app)(?:的)?(?:产品经理|(?:前端|后端|测试|软件|全栈)(?:工程师|开发)?|交互设计师|数据分析师)(?:岗|面试)?$/u.test(
        compact,
      )
    )
      return 'internet';
    return 'outside';
  }
  if (roleSignals.some((re) => re.test(goal) || re.test(compact))) return 'internet';
  return 'unknown';
}

export function targetSignal(goal: string, jd: string): RoleSignal {
  const position = jd || goal;
  const target = position.match(
    /(?:目标岗位|应聘岗位|职位名称|岗位名称|求职意向|招聘岗位|^岗位|^职位|job title)\s*[：:]\s*([^。；\n]+)/imu,
  )?.[1];
  const signal = internetRole(target || position);
  if (signal !== 'unknown' || target) return signal;
  if (!jd) {
    const withoutResume = goal.split(/(?:简历|个人经历|工作经历|resume)\s*[：:]/iu, 1)[0]!;
    const later = withoutResume
      .split(/[。；;\n]/u)
      .slice(1, 4)
      .map(internetRole);
    return later.find((v) => v !== 'unknown') ?? 'unknown';
  }
  return internetRole(goal);
}
