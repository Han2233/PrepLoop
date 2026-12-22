# 前端规范

适用于 `src/app/` 与 `src/components/` 中的所有界面代码。风格经 O1-20 从三个方向的可交互原型中选定（[改版方向原型](https://claude.ai/artifact/QKTSPrqCGZmyborrmciZy3)，需要权限）：**全站采用“明亮引导”方向；课堂和模拟面试另用“舞台”做法**。原来的“清爽工具”风格已按 [ADR-0024](decisions/0024-visual-refresh-and-stage-classroom.md) 放开并替换。

> **舞台：** 舞台式课堂（O1-21）和模拟面试（O1-24）使用原型中“舞台”方向的做法：页面顶部一块深色舞台区，显示老师或面试官头像（文字缩写，不用插图）和说话状态，当前播放的内容用醒目的强调色。舞台的颜色沿用本方向的靛蓝，变量见第 2 节（O1-21 新增）；说话时头像外圈用 `motion-safe:animate-speaking`，音频条用 `motion-safe:animate-audio-bar`。舞台上的图示放在 `bg-card` 底板上。其他页面不用舞台。
>
> **浏览器走查：** 用 `next dev --hostname 127.0.0.1` 启动开发服务器，用无头 Chromium 或 Edge 截图检查桌面、390px 宽度和深色模式。浏览器加上 `--remote-debugging-address=127.0.0.1 --disable-background-networking --disable-features=MediaRouter,DialMediaRouteProvider,CastMediaRouteProvider`，避免触发 macOS 的本地网络权限。在离线模式（`AI_PROVIDER=fake`）下同时运行 `pnpm worker`，注册测试账号即可走完整流程，但离线复盘不会保留反馈，反馈卡片的样式要在 `/dev/ui` 上看。

设计变量定义在 [`src/app/globals.css`](../src/app/globals.css)。新增或修改变量时，必须同时给出浅色和深色值，并更新本文第 2 节。

## 1 风格定位与原则

浅色冷调的页面底，卡片不用边框而用柔和阴影浮在底色上，每页只有一块抬高的主区块。整体友好、主次清楚，像一个陪你准备面试的学习工具，而不是营销页或游戏化产品。

1. **主次清楚。** 每页最多一个抬高区块（`Card variant="raised"`），放这一页最需要用户看到或去做的事，例如项目主页的“下一步”、复盘页的本场概览。其余内容用普通卡片，卡片内的次级内容（原话、依据、信息不足的反馈）用次级底。不要让所有区块分量相同。
2. **颜色有分工。** 中性色承担版面；靛蓝主色用于主要操作、选中态、焦点和抬高区块；技能状态、问题类型、原话高亮使用第 3 节的固定配色，不挪作装饰。
3. **证据可定位。** 每条反馈都能点到原话、录音位置和参考资料；界面上显示所依据的转写版本和评价规则版本。按项目目标规划的版本显示为“项目专属评价要点”“项目专属题目”等，不显示内部 ID（`versionLabel`）。
4. **数字由程序产生，不评判人。** 页面可以显示计数和进度（如“已作答 5 / 6”、路线中已展现的技能数），但只能由程序从已核验的记录统计；不显示模型直接给出的分数，也不做排名、积分或连胜。描述回答本身，不评价人。
5. **一致。** 同一个状态在所有页面长得一样，只用第 4 节的共享组件实现。

## 2 设计变量

组件中只能使用由变量生成的 Tailwind 类，例如 `bg-card`、`text-muted-foreground`、`border-border`、`shadow-card`、`bg-raised`、`text-status-gap`、`bg-issue-knowledge-soft`、`rounded-card`、`text-body`。禁止写死颜色（见第 10 节，lint 会检查）。

### 2.1 颜色

| 变量 | Tailwind 类示例 | 浅色 | 深色 | 用途 |
| --- | --- | --- | --- | --- |
| `--background` | `bg-background` | `#F4F5FA` | `#0D0E16` | 页面底色 |
| `--foreground` | `text-foreground` | `#151726` | `#ECEDF6` | 主要文字 |
| `--card` | `bg-card` | `#FFFFFF` | `#161826` | 面板、卡片 |
| `--card-border` | `border-card-border` | 透明 | `#1F2235` | 卡片边框（浅色靠阴影分层，深色补一条细边） |
| `--muted` | `bg-muted` | `#EDEFF6` | `#1F2235` | 次级底色、标签底、选中导航 |
| `--muted-foreground` | `text-muted-foreground` | `#4B4F66` | `#B2B5CC` | 次要文字、说明 |
| `--subtle-foreground` | `text-subtle-foreground` | `#62677F` | `#8D91AB` | 时间戳、辅助信息（12px 及以上） |
| `--border` | `border-border` | `#E2E4EE` | `#282B42` | 面板与表单边框 |
| `--border-subtle` | `border-border-subtle` | `#EDEFF6` | `#1F2235` | 列表行分隔线 |
| `--border-strong` | `border-border-strong` | `#D3D6E4` | `#33374F` | 次要按钮边框、需要更明显的分隔 |
| `--track` | `bg-track`、`stroke-track` | `#E2E4EE` | `#2C3048` | 进度条与环形图的底轨、骨架屏 |
| `--primary` | `bg-primary` | `#4F46E5` | `#5B50EE` | 主要按钮、播放头、选中边框 |
| `--primary-foreground` | `text-primary-foreground` | `#FFFFFF` | `#FFFFFF` | 主要按钮文字 |
| `--primary-soft` | `bg-primary-soft` | `#EEEDFF` | `#221F48` | 轻量强调底（`soft` 按钮、空状态图标底） |
| `--primary-soft-foreground` | `text-primary-soft-foreground` | `#3730A3` | `#CFCBFF` | 链接、候选人标签、次要强调按钮文字 |
| `--ring` | `ring-ring` | `#4F46E5` | `#A49DFF` | 键盘焦点环 |
| `--selection-ring` | `ring-selection-ring` | `#DCDAFE` | `#3A3480` | 选中卡片外圈 |
| `--raised-border` | `border-raised-border` | `#E0DDFB` | `#2F2B63` | 抬高区块的边框和区块内分隔线 |
| `--destructive` | `bg-destructive` | `#DC2626` | `#DC2626` | 删除等危险操作 |
| `--error-foreground` | `text-error-foreground` | `#B91C1C` | `#FCA5A5` | 字段错误、失败原因与无效输入边框 |
| `--success` | `text-success` | `#15803D` | `#86EFAC` | “已核验”等确认状态 |

业务语义色（第 3 节使用），每组都有文字色和浅底色（`-soft`）：

| 变量 | 浅色 文字 / 底 | 深色 文字 / 底 |
| --- | --- | --- |
| `--status-unverified` | `#52525B` / `#F4F4F5` | `#C4C4CC` / `#26262E` |
| `--status-demonstrated` | `#0F766E` / `#CCFBF1` | `#5EEAD4` / `#0B2B28` |
| `--status-gap` | `#9A3412` / `#FFEDD5` | `#FDBA74` / `#3B1D0B` |
| `--status-studied` | `#1E40AF` / `#DBEAFE` | `#93C5FD` / `#172036` |
| `--status-retested` | `#166534` / `#DCFCE7` | `#86EFAC` / `#0F2A1A` |
| `--issue-knowledge` | `#9A3412` / `#FFEDD5` | `#FDBA74` / `#3B1D0B` |
| `--issue-expression` | `#1E40AF` / `#DBEAFE` | `#93C5FD` / `#172036` |
| `--issue-detail` | `#0F766E` / `#CCFBF1` | `#5EEAD4` / `#0B2B28` |
| `--issue-context` | `#3F3F46` / `#F4F4F5` | `#C4C4CC` / `#26262E` |

| 变量 | 浅色 | 深色 | 用途 |
| --- | --- | --- | --- |
| `--highlight` / `--highlight-active` | `#FEF3C7` / `#FDE68A` | `#2E2A17` / `#6B5A12` | 原话高亮：未选中 / 选中 |
| `--highlight-neutral` / `--highlight-neutral-active` | `#F4F4F5` / `#E4E4E7` | `#23232A` / `#3A3A44` | 信息不足的原话 |
| `--highlight-ring` | `#A5B4FC` | `#A49DFF` | 选中原话的外圈 |
| `--speaker-interviewer` | `#71717A` | `#6B6B76` | 时间轴：面试官发言段 |
| `--speaker-candidate` | `#6366F1` | `#8179FF` | 时间轴：候选人发言段 |
| `--marker` | `#F59E0B` | `#F59E0B` | 时间轴：反馈位置（选中时改用 `--primary`） |
| `--stage` / `--stage-solid` | 渐变 `#1D1B45 → #26226A → #2E2A7E` / `#1F1C4A` | 渐变 `#0E0D24 → #15133A → #1B1850` / `#121030` | 舞台底色：`bg-stage-gradient`；舞台上的主按钮文字用 `text-stage` |
| `--stage-foreground` / `--stage-muted` | `#F4F3FF` / `#C3C0EA` | `#EEEDFF` / `#B4B1DE` | 舞台上的文字 |
| `--stage-surface` / `--stage-surface-hover` / `--stage-border` | 白色 8% / 15% / 16% | 白色 6% / 12% / 13% | 舞台上的次要按钮、开关和分隔 |
| `--live` | `#A5B4FC` | `#A49DFF` | 正在讲解：头像外圈、音频条、“自动翻页”开关 |
| `--avatar` / `--avatar-foreground` | 渐变 `#6D5CF6 → #3B6CF0` / `#FFFFFF` | 渐变 `#6A58F2 → #3563E0` / `#FFFFFF` | 老师、面试官的文字头像：`bg-avatar` |

### 2.2 字号

| 类 | 大小 / 行高 | 用途 |
| --- | --- | --- |
| `text-heading` | 28px / 1.25，`font-bold` | 页面标题（每页一个 h1，用 `PageHeader`） |
| `text-feature` | 20px / 1.35，`font-bold` | 手机项目主卡的任务标题 |
| `text-title` | 16px / 1.5，`font-semibold` | 区块标题（h2） |
| `text-body` | 14px / 1.65 | 正文、反馈内容；转写文字用 `leading-relaxed` 以上 |
| `text-meta` | 13px / 1.5 | 说明、次要信息、按钮 |
| `text-caption` | 12px / 1.5 | 徽标、时间戳、图例 |

字体使用系统字体栈（`font-sans`），不加载网络字体。时间、时长、计数等数字使用 `tabular-nums`。

### 2.3 圆角

| 类 | 大小 | 用于 |
| --- | --- | --- |
| `rounded-card` | 24px | 面板、卡片、抬高区块 |
| `rounded-item` | 16px | 卡片内的列表项（技能项、对话气泡、子卡片）、图标底座 |
| `rounded-lg` | 12px | 输入框、下拉框、弹出层等表单控件（shadcn 默认基于 `--radius` = 12px） |
| `rounded-full` | 药丸 / 圆形 | **所有按钮**、徽标、标签、导航项、时间轴轨道 |

### 2.4 间距与尺寸

- 内容区最大宽度 1240px，左右内边距 24px，区块间距 16px。
- 面板内边距 16–20px；列表行内边距 12px × 20px，行间用 `border-border-subtle` 分隔。
- 按钮高度：默认 36px，小号 30px，大号 44px（只用于抬高区块里的主要操作）；图标 14–16px。
- 可点击区域不小于 24 × 24px（时间轴标记等小元素扩大透明点击区域）。

### 2.5 层级与阴影

页面分三层，每层的写法固定：

| 层 | 写法 | 浅色 | 深色 | 用于 |
| --- | --- | --- | --- | --- |
| 抬高 | `Card variant="raised"`：`bg-raised` + `border-raised-border` + `shadow-raised` | 渐变 `#E8E6FF → #F3EEFF → #FFFFFF`，靛蓝投影 | 渐变 `#27225E → #1C1C3A → #161826`，靛蓝投影 | 每页最多一个：下一步、本场概览 |
| 卡片 | `Card`：`bg-card` + `border-card-border` + `shadow-card` | 白底、柔和阴影、无边框 | `#161826` + 细边 + 深色阴影 | 路线方向、反馈卡片、侧栏、表单 |
| 次级底 | `Card variant="inset"` 或 `bg-muted` | `#EDEFF6` | `#1F2235` | 卡片内的原话、依据、信息不足的反馈 |

- 阴影变量：`shadow-card`（卡片）、`shadow-raised`（抬高区块）、`shadow-primary`（主要按钮）、`shadow-popover`（弹出菜单、对话框、提示）。数值见 `globals.css` 的 `--elevation-*`。
- 抬高区块里的分隔线用 `border-raised-border`，悬停和选中底用 `bg-card`。
- 选中态：`border-primary` + 3px `selection-ring` 外圈。

## 3 业务状态的统一表现

### 3.1 技能状态（`SkillStatus`）

| 状态 | 文案 | 颜色 | 图标（lucide） |
| --- | --- | --- | --- |
| `unverified` | 待验证 | `status-unverified` | `CircleDashed` |
| `demonstrated` | 已展现 | `status-demonstrated` | `MessageCircleCheck`，在清单里附上该次回答原话 |
| `gap_found` | 发现缺口 | `status-gap` | `CircleAlert` |
| `studied` | 补强待复测 | `status-studied` | `BookOpen` |
| `reassessed` | 已复测 | `status-retested` | `CircleCheck` |

状态始终“图标 + 文字”同时出现，不能只靠颜色区分。技能地图顶部显示汇总（如“已复测 2 / 6 · 发现缺口 1”），并提示“完成短课不等于掌握，需要复测确认”。

### 3.2 反馈（finding）

| 问题类型（`IssueType`） | 徽标文案 | 颜色 |
| --- | --- | --- |
| `knowledge_gap` | 知识缺口 | `issue-knowledge` |
| `unclear_expression` | 表达不清 | `issue-expression` |
| `missing_project_detail` | 项目细节不足 | `issue-detail` |
| `insufficient_context` | 上下文不足 | `issue-context` |

| 核验结果（`VerificationVerdict`） | 显示 |
| --- | --- |
| `keep` | `CircleCheck` + “已核验”，`text-success` |
| `revise` | `CircleCheck` + “已核验（已修正）”，`text-success` |
| `insufficient_evidence` | `CircleMinus` + “信息不足 · 不作负面判断”，`text-muted-foreground`；徽标改为中性色，原话用中性高亮 |
| `withdraw` | 默认不显示，收在“查看已撤回的草稿（n）”折叠区，灰色 |

反馈卡片结构固定：问题类型徽标 + 技能 + 核验结果 → 具体判断 → 原话（时间 + 高亮引文）→ 底栏（评价要点 · 参考资料链接 · 后续行动按钮）。

### 3.3 原话、说话人与时间轴

- 原话高亮：未选中 `bg-highlight`，选中 `bg-highlight-active` + `highlight-ring` 外圈；信息不足的反馈使用 `highlight-neutral` 系列。
- 说话人标签：候选人 `text-primary-soft-foreground`，面试官 `text-muted-foreground`；面试官的发言文字也用 `text-muted-foreground`，候选人用 `text-foreground`。
- 时间轴：问题标记（Q1、追问 1…）在上，面试官、候选人两条轨道（`speaker-*`），反馈位置标记在下（`marker`，选中为 `primary`），播放头用 `primary`。时间精度不足时显示可用范围，不画精确点。

## 4 组件

- 基础组件使用 **shadcn/ui**（复制到 `src/components/ui/`，按本文变量调整），图标只用 **lucide-react**。不引入其他 UI 库、图标库、图标字体，不用 emoji 当图标。
- 按钮变体：`primary`（实心强调色 + `shadow-primary`）、`secondary`（`bg-card` + `border-border-strong`）、`soft`（`bg-primary-soft`）、`ghost`、`destructive`；尺寸 `sm`、默认、`lg`；全部 `rounded-full`。
- 卡片：`Card` 有 `default`、`raised`、`inset` 三种，对应第 2.5 节的三层。
- 业务组件统一实现、各页面复用，不要在页面里重复手写：

| 组件 | 位置 | 说明 |
| --- | --- | --- |
| `SkillStatusBadge` / `SkillStatusIcon` | `components/skills/` | 第 3.1 节 |
| `RouteProgressRing`、`SkillSegmentBar` | `components/skills/` | 路线技能按状态分段的进度环（带图例和“完成短课不等于掌握”提示）和每项一格的分段条（O1-22）；计数只来自已核验的技能记录 |
| `SkillArea` | `components/skills/` | 技能地图的可折叠领域卡片（O1-30）：领域进度、分段条和技能卡片；分区和默认展开规则在 `lib/skill-map-view.ts` |
| `IssueTypeBadge`、`VerdictLabel` | `components/review/` | 第 3.2 节 |
| `FindingCard` | `components/review/` | 反馈卡片，支持选中态；原话片段和时间直接显示在卡片里，可点击定位，练习建议和行动按钮在卡片底部（O1-29） |
| `ReportOverview`、`QuestionNav` | `components/review/` | 作答进度环、本场待办和按主问题分组的选题列表。已解决的行动在题目下标明“复测已补上”，保留当时的原话和评价 |
| `EvidenceHighlight` | `components/review/` | 原话高亮片段 |
| `TranscriptView` | `components/review/` | 转写文字，支持定位到发言 |
| `AudioTimeline` | `components/review/` | 播放器 + 说话人轨道 + 标记 + 播放头 |
| `JobProgress` | `components/common/` | 后台任务步骤与状态 |
| `LessonReader` | `components/lessons/` | 舞台式课堂：老师头像与字幕、图示底板、播放控制、讲解词与问答侧栏；播放规则在 `lib/classroom-player.ts`，音频与键盘在 `use-lesson-player.ts` |
| `StageAvatar`、`AudioBars`、`stageButton` | `components/common/` | 舞台上的说话人头像（文字缩写，说话时外圈动画）、音频条和舞台按钮样式，课堂和模拟面试共用 |
| `InterviewStage` | `components/interviews/` | 模拟面试舞台（O1-24）：面试官与朗读状态、本题内的问答对话流；不显示题号、总数、追问序号和评价 |
| `FlowFigure`、`SequenceFigure` | `components/lessons/` | 流程图、时序图（ADR-0027），按容器宽度切换横排、竖排和手机窄版 |
| `PageHeader` | `components/common/` | 页面标题区：上方的项目名或返回链接、h1、说明、版本等信息、右侧操作 |
| `SettingsDialog` | `components/common/` | 在当前页打开朗读设置。关闭后保留面试题和作答内容。题量和追问次数在模拟面试准备页设置 |
| `EmptyState`、`ErrorState`、`LoadingState` | `components/common/` | 空、错、加载状态（加载为页面标题和首张卡片的骨架） |

## 5 布局

- **应用外壳**　顶栏保留标志、项目、学习空间、面试记录和账户。项目内的“面试准备”“模拟面试”“复盘与补强”各有固定地址，在新项目中同样可点。“练习记录”和“项目资料”位于项目名旁。当前所在栏目高亮，离线状态和设置 Key 在账户旁。
- **内容容器：** 工作区最大宽度 1240px。手机内边距与区块间距 12px，宽屏横向留白 24px，区块间距 20px。
- **主次两栏**　准备页、复盘详情和同题对比在视口宽度达到 580px 时并排展示。其他项目页按实际可用的内容宽度决定是否分栏。窄屏准备页先显示当前练习，提供“切换考点”链接。
- 页面模式：

| 页面 | 布局 |
| --- | --- |
| 面试准备 | 左栏按方向列考点和状态，顶端放技能地图入口与进度环。右侧渐变卡展示选中考点、时间、情境和操作。情境仅使用原题已有的内容，评价要点默认收起。未结束的面试和新报告在卡内提示 |
| 模拟面试开场 | 左侧调整题量和每题追问上限，按可用主问题数展示最多回答次数和预计用时，可开始或继续。右侧可导入已有面试录音 |
| 复盘与补强 | 左侧列报告和处理状态。右侧优先显示待办，暂无待办时可回看同题对比。没有回答时可去模拟面试或导入录音 |
| 练习记录、项目资料 | 记录按时间和类型整理短课、面试、录音和复测，旁边展示有记录支持的变化。资料页将准备目标与简历、岗位描述及版本操作并排展示 |
| 复盘详情 | 保留场次、日期、版本与录音时间轴。左栏是作答环、待办和题目列表，右栏展示选中题目的反馈、引文、补强与复测操作。点击原话展开并定位全文。未作答的题只显示原题和跳过状态。已补上的问题保留历史证据和同题对比 |
| 技能地图 | 有准备路线的项目：抬高的“本项目路线”区块（方向数、技能数和路线进度环）→ 状态计数（可筛选岗位全部技能）→ 选中技能的依据 → “路线中的技能”按路线顺序编号、默认展开 → “其余岗位技能”按领域默认收起。每个领域是可折叠卡片，标题旁写“n / m 项已展现或已复测”和每项一格的分段条；技能在 `grid` 自适应列（每项最小 240px）里显示技能名、状态徽标、日期和来源。筛选时所有领域展开，选中技能所在的领域展开。没有准备路线的旧项目按领域全部展开。选择后可查看支撑当前状态的原话、资料或学习记录，筛选与选中技能可通过 URL 重开 |
| 模拟面试 | 单栏居中，最大宽度 720px；上方舞台显示面试官、朗读状态和本题内的问答对话流，作答区在舞台下方的卡片里；一次只等待一个问题，作答中隐藏题号、总数与追问序号，结束后的问答记录显示主问题和追问序号；面试中不显示任何评价 |
| 学习空间 | 分步内容（主栏，正文最大宽度 720px），目录在桌面次栏，窄屏在正文上方选择步骤。默认先看图文，切换到听讲时留在同一步。切回图文暂停播放。课程图可在原处放大，数值图可展开原始数表。账户或课程内可按需打开课堂练习，有题时才出现作答区。主栏下方可围绕当前步骤继续课堂问答；课后自测可查看每次提交的回答与反馈，并手动完成学习。练习记录中可回看每节短课的问答和练习 |
| 回答对比 | 原回答与复测回答按评价要点左右对齐。同题同规则且有双方证据时，把已讲清的要点提前，每个要点只展示一次。完整回答和两份复盘入口在下方展开，版本有变化时明确提示 |

## 6 交互约定

- 默认使用 Server Component；只在需要状态或事件的叶子组件上加 `'use client'`。
- 课堂里的容量滑块同时支持键盘和精确输入。事件可以用按钮交换，也可以拖动；两种方式显示相同的逐步结果。默认先显示原有条件下的图和读数，关闭课堂练习仍能操作课件。
- 准备清单每项用小号次要按钮显示“查看 N 条依据”。展开后箭头朝上，资料名称、版本和“查看原文”放在对应引文上方。
- **反馈定位**　点击待办或题目后切换到对应反馈，点击原话后展开并定位问答全文。有可靠录音时间时才移动播放头。来源链接保留具体报告和原话位置。
- **默认少而精：** 只显示核验后保留或修正的反馈，信息不足的以中性样式显示，撤回的折叠。
- **加载：** 内容区用骨架屏；提交中按钮禁用并显示进行中的文字（如“保存中…”）。
- **后台任务：** 显示当前步骤和状态（排队中 / 处理中 / 等待你校对 / 完成 / 失败）；失败时给出原因和重试按钮；说明关闭页面不影响处理。排队中时用 `JobProgress` 的 `waiting` 说明在等什么（O1-19）：同一车道前面有几个任务排队、几个正在处理，等待重试的秒数，或处理位空闲却超过 30 秒没开始时提示后台服务可能没有运行。只显示数量，不显示其他账户的任务内容。
- **空状态：** 一句说明 + 一个下一步按钮。
- **错误：** 页面级错误用 `error.tsx`；表单错误显示在对应字段旁；toast 只用于操作结果的短提示。
- **危险操作**（删除项目、删除录音）需要二次确认。
- **表单：** Server Action + zod 校验，字段级错误提示。
- **对话输入：** 课堂问答等多行对话框按 Enter 发送、Shift + Enter 换行，输入法选词时按 Enter 不发送，并在输入框旁说明按键。

## 7 文案

- 界面使用简体中文；技术术语保留英文（Redis、P95）。中文与英文、数字之间加空格；标点用全角。
- **描述回答，不评价人：** 写“回答没有说明更新顺序”，不写“你不懂缓存一致性”。
- 信息不足统一写“信息不足 · 不作负面判断”；不能把“没有讲到”写成“不会”或“没做过”。
- 课程阅读位置、完成节数和技能证据分开显示。已完成的短课用“回看短课”，有缺口并完成补强才用“补强待复测”。学完不写“已掌握”。
- 项目、面试记录和录音入口用同一个处理状态。排队、处理中、失败、未识别到发言和未作答要区分，按钮对应当前可以完成的操作。
- 开始前按可用考点数和设置值中较小的一项显示题量、追问上限和大约用时。题量偏好保持原值。资料更新中保留续答和历史入口，失败时就地重试。时间选择只改变今天的建议。单题练习、原题复测和完整面试分别说明，面试中隐藏题号和评价。
- 状态、问题类型、行动的名称以 [glossary.md](glossary.md) 为准。
- 按钮用动词短语：开始短课、重新回答、补充我的经历、查看前后对比。
- 时间写 `mm:ss`（如 01:14），日期写“11 月 18 日”，不在当年时加年份“2025 年 12 月 31 日”，需要钟点时写“11 月 18 日 09:05”（`formatDate` / `formatDateTime`，香港时间）。

### 练习入口与收尾（O3）

- 让位置、大小和顺序说明下一步。首屏保留一个主操作。保留会影响选择的事实，例如草稿范围、看提示的影响、保存失败和录音待校对。
- 项目默认先选 15 分钟，明确只有五分钟的新目标可先选 5 分钟。5 分钟练一题，15 分钟先上课，30 分钟按保存的题量与追问上限估时，整场最多约 25 分钟才推荐模拟。切换时间不会修改面试设置。
- 优先续答正在进行的面试。完成短课后接同考点练习。有待处理的原题补强任务时，优先重答对应原题。复盘完成后可选「稍后再看」或「今天先到这」，当前浏览器按项目只记住该报告 ID，历史仍能打开，新报告可再次提醒。
- 课堂先给图和这一步的结论，再给翻页或完成动作。单题提示、正式模拟跳题和交卷确认按 [ADR-0030](decisions/0030-guided-practice.md) 执行。直接启动练习的按钮写实际动作，跳转到反馈的按钮明确写「看反馈」。

## 8 深色模式

- 跟随系统设置（`prefers-color-scheme`），所有颜色通过变量自动切换。
- 组件中**不要写 `dark:` 颜色类**；需要深浅色不同的地方，新增变量。
- 首版不做手动切换；需要时改为 class 策略并新增切换按钮。

开发时访问 `/dev/ui` 可以并排比较相同组件的两套主题，窄屏会纵向排列。示例区域用 `data-preview-theme` 复用全站变量。页面包含可切换的核验结果、原话定位、备注编辑、页面状态与后台任务状态。

## 9 可访问性与响应式

- 文字对比度不低于 4.5:1（上表的变量组合已满足）；状态用“图标 + 文字”，不只靠颜色。
- 可点击元素必须是 `<button>` 或 `<a href>`；只有图标的按钮加 `aria-label`；保留 `focus-visible` 焦点环（`ring-ring`）。
- 桌面优先：≥ 1024px 双栏，更窄时单栏堆叠。手机上除复盘时间轴的精细操作外，其他功能都应可用。
- 音频播放器可用键盘操作（播放/暂停、前进后退）。

### 分板块准备（O6）

沿用桌面左侧目录、右侧练习卡和时长选择。目录上方显示可练题数和已备齐板块数，进度环只反映学习证据。未完成项原位提供优先准备或重试。职责、原文、评价依据和资料差异按需展开。首题已可练时继续显示当前题，模拟面试预览按当前可用量显示。

## 10 禁止事项

| 禁止 | 检查方式 |
| --- | --- |
| 在界面代码中写死颜色：hex 值、Tailwind 调色板类（`bg-blue-500`）、任意颜色值（`bg-[#fff]`） | ESLint |
| 在组件中写 `dark:` 颜色类 | ESLint |
| 引入其他 UI 组件库、图标库、图标字体，用 emoji 当图标 | 评审 |
| 不走变量的渐变和阴影（只用 `bg-raised` 和第 2.5 节的 `shadow-*`）；一页出现多个抬高区块 | 评审 |
| 玻璃拟态、彩色左边框卡片、装饰性插图 | 评审 |
| 由模型直接给出的分数、百分制、排名、积分、连胜 | 评审 |
| 模拟面试进行中显示评价 | 评审 |
| 在页面中重复手写第 4 节已有的业务组件或页面标题区 | 评审 |

首页先给免登录后端试答入口，预写反馈标明来源。自定义目标在同页填写，登录后可选简历或岗位资料。项目列表每行写出下一步（与项目主页的“下一步”同一规则）、最近一场面试的日期和状态，以及最新复盘里待完成的行动数（O1-19）。项目内的导航与选题规则见 [ADR-0031](decisions/0031-project-navigation.md)。

### 模拟面试与进度环（O7）

开场卡片并排选择面试类型和时长。15 分钟场再显示专项选择。保存的题量与追问偏好放在折叠区，实际题量受当前可练内容限制。面试舞台展示轮次和预计剩余作答时间，时间到仍可提交。结束页说明还有多少道主问题没来得及问。准备页保留进度环，有核心职责目录时显示有独立证据的职责数，详情按状态展开。

### 面试中的材料和等待（O8）

面试舞台沿用现有控件。现场材料在宽屏和问题并排，在窄屏位于问题上方，保留换行。朗读只读问题。等待下一题时保留刚刚保存的回答，提供离开和结束入口。页面首次可见才确认题目已展示，刷新不会重置作答时间。完整模拟结束页保留复盘入口，反问可以跳过。能回答时先展示岗位原文，避免给候选人下评语。

### 连练选择和复盘预览（O9）

项目完成过非 HR 的完整模拟后，可在非 HR、非 5 分钟档的准备界面选择本场目标。沿用现有表单控件，默认拓展新场景。

等待新题时保留刚提交的回答。页面可见时，开始等待的前 10 秒每 450 毫秒刷新，随后至 25 秒每秒刷新，之后每 2.5 秒刷新。结束页显示复盘进度和已核验的反馈，点开可回看对应原话，整场就绪后进入正式复盘。
