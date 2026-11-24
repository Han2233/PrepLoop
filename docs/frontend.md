# 前端规范

适用于 `src/app/` 与 `src/components/` 中的所有界面代码。风格经组员从三个方向的 demo 中选定（[风格 demo](https://claude.ai/artifact/HCd4hm3zKHWqC9ceEK6CAs)，需要权限）：**整体采用“清爽工具”风格，圆角采用“温和学习”的大圆角，深色模式采用“深色专注”的配色**。

> **2026-11-23 起：** 按 [ADR-0024](decisions/0024-visual-refresh-and-stage-classroom.md)，第 1 节原则 1–2、第 2.5 节，以及第 10 节中的视觉禁止项（渐变、阴影、装饰、颜色只表达语义、不显示分数和进度类元素）不再是硬性规则。O1-20 选定新方向后会重写本文。在那之前，第 2 节的变量值仍是现行样式，ADR-0024 列出的保留约束继续有效。
>
> **浏览器走查：** 用 `next dev --hostname 127.0.0.1` 启动开发服务器，用无头 Chromium 或 Edge 截图检查桌面、390px 宽度和深色模式。浏览器加上 `--remote-debugging-address=127.0.0.1 --disable-background-networking --disable-features=MediaRouter,DialMediaRouteProvider,CastMediaRouteProvider`，避免触发 macOS 的本地网络权限。在离线模式（`AI_PROVIDER=fake`）下注册测试账号即可走完整流程，但离线复盘不会保留反馈，反馈卡片的样式要在 `/dev/ui` 上看。

设计变量定义在 [`src/app/globals.css`](../src/app/globals.css)。新增或修改变量时，必须同时给出浅色和深色值，并更新本文第 2 节。

## 1 风格定位与原则

1. **信息清晰优先于装饰。** 白底、细边框分隔、信息密度适中，像一个专业工具，而不是营销页或游戏化学习产品。
2. **颜色只表达语义。** 中性色承担版面，强调色只用于主要操作、选中态和焦点；技能状态、问题类型、原话高亮使用第 3 节的固定配色。
3. **证据可定位。** 每条反馈都能点到原话、录音位置和参考资料；界面上显示所依据的转写版本和评价规则版本。按项目目标规划的版本显示为“项目专属评价要点”“项目专属题目”等，不显示内部 ID（`versionLabel`）。
4. **不评判、不打总分。** 描述回答本身，不评价人；不显示总分、百分制、等级或排名。
5. **一致。** 同一个状态在所有页面长得一样，只用第 4 节的共享组件实现。

## 2 设计变量

组件中只能使用由变量生成的 Tailwind 类，例如 `bg-card`、`text-muted-foreground`、`border-border`、`text-status-gap`、`bg-issue-knowledge-soft`、`rounded-card`、`text-body`。禁止写死颜色（见第 10 节，lint 会检查）。

### 2.1 颜色

| 变量 | Tailwind 类示例 | 浅色 | 深色 | 用途 |
| --- | --- | --- | --- | --- |
| `--background` | `bg-background` | `#FAFAFA` | `#0B0B0F` | 页面底色 |
| `--foreground` | `text-foreground` | `#18181B` | `#EDEDF0` | 主要文字 |
| `--card` | `bg-card` | `#FFFFFF` | `#141419` | 面板、卡片 |
| `--muted` | `bg-muted` | `#F4F4F5` | `#1E1E25` | 次级底色、标签底、选中导航 |
| `--muted-foreground` | `text-muted-foreground` | `#52525B` | `#B4B4BD` | 次要文字、说明 |
| `--subtle-foreground` | `text-subtle-foreground` | `#71717A` | `#8E8E99` | 时间戳、辅助信息（12px 及以上） |
| `--border` | `border-border` | `#E4E4E7` | `#26262E` | 面板边框 |
| `--border-subtle` | `border-border-subtle` | `#F4F4F5` | `#1E1E25` | 列表行分隔线 |
| `--primary` | `bg-primary` | `#4F46E5` | `#7C3AED` | 主要按钮、播放头、选中边框 |
| `--primary-foreground` | `text-primary-foreground` | `#FFFFFF` | `#FFFFFF` | 主要按钮文字 |
| `--primary-soft` | `bg-primary-soft` | `#EEF2FF` | `#1A1726` | 轻量强调底（`soft` 按钮，如反馈卡片的后续行动） |
| `--primary-soft-foreground` | `text-primary-soft-foreground` | `#3730A3` | `#DDD6FE` | 链接、候选人标签、次要强调按钮文字 |
| `--ring` | `ring-ring` | `#4F46E5` | `#A78BFA` | 键盘焦点环 |
| `--selection-ring` | `ring-selection-ring` | `#E0E7FF` | `#4C1D95` | 选中卡片外圈 |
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
| `--highlight-ring` | `#A5B4FC` | `#A78BFA` | 选中原话的外圈 |
| `--speaker-interviewer` | `#71717A` | `#6B6B76` | 时间轴：面试官发言段 |
| `--speaker-candidate` | `#6366F1` | `#8B5CF6` | 时间轴：候选人发言段 |
| `--marker` | `#F59E0B` | `#F59E0B` | 时间轴：反馈位置（选中时改用 `--primary`） |

### 2.2 字号

| 类 | 大小 / 行高 | 用途 |
| --- | --- | --- |
| `text-heading` | 22px / 1.3，`font-semibold` | 页面标题（每页一个 h1） |
| `text-title` | 15px / 1.5，`font-semibold` | 区块标题（h2） |
| `text-body` | 14px / 1.65 | 正文、反馈内容；转写文字用 `leading-relaxed` 以上 |
| `text-meta` | 13px / 1.5 | 说明、次要信息、按钮 |
| `text-caption` | 12px / 1.5 | 徽标、时间戳、图例 |

字体使用系统字体栈（`font-sans`），不加载网络字体。时间、时长等数字使用 `tabular-nums`。

### 2.3 圆角

| 类 | 大小 | 用于 |
| --- | --- | --- |
| `rounded-card` | 20px | 面板、卡片 |
| `rounded-item` | 16px | 卡片内的列表项（技能项、对话气泡、子卡片） |
| `rounded-lg` | 12px | 输入框、下拉框、弹出层等表单控件（shadcn 默认基于 `--radius` = 12px） |
| `rounded-full` | 药丸 / 圆形 | **所有按钮**、徽标、标签、导航项、时间轴轨道、图标底座 |

### 2.4 间距与尺寸

- 内容区最大宽度 1240px，左右内边距 24px，区块间距 16px。
- 面板内边距 16–20px；列表行内边距 12px × 20px，行间用 `border-border-subtle` 分隔。
- 按钮高度：默认 36px，小号 30px；图标 14–16px。
- 可点击区域不小于 24 × 24px（时间轴标记等小元素扩大透明点击区域）。

### 2.5 边框与阴影

- 用 1px `border-border` 分隔面板，不用大面积阴影。
- 选中态：`border-primary` + 3px `selection-ring` 外圈。
- 只有浮层（弹出菜单、对话框、提示）使用小阴影。

## 3 业务状态的统一表现

### 3.1 技能状态（`SkillStatus`）

| 状态 | 文案 | 颜色 | 图标（lucide） |
| --- | --- | --- | --- |
| `unverified` | 待验证 | `status-unverified` | `CircleDashed` |
| `demonstrated` | 已展现 | `status-demonstrated` | `MessageCircleCheck`，在清单里附上该次回答原话 |
| `gap_found` | 发现缺口 | `status-gap` | `CircleAlert` |
| `studied` | 已学习 | `status-studied` | `BookOpen` |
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
- 按钮变体：`primary`（实心强调色）、`secondary`（`bg-card` + 边框）、`soft`（`bg-primary-soft`）、`ghost`、`destructive`；全部 `rounded-full`。
- 业务组件统一实现、各页面复用，不要在页面里重复手写：

| 组件 | 位置 | 说明 |
| --- | --- | --- |
| `SkillStatusBadge` / `SkillStatusIcon` | `components/skills/` | 第 3.1 节 |
| `IssueTypeBadge`、`VerdictLabel` | `components/review/` | 第 3.2 节 |
| `FindingCard` | `components/review/` | 反馈卡片，支持选中态 |
| `EvidenceHighlight` | `components/review/` | 原话高亮片段 |
| `TranscriptView` | `components/review/` | 转写文字，支持定位到发言 |
| `AudioTimeline` | `components/review/` | 播放器 + 说话人轨道 + 标记 + 播放头 |
| `JobProgress` | `components/common/` | 后台任务步骤与状态 |
| `EmptyState`、`ErrorState`、`LoadingState` | `components/common/` | 空、错、加载状态 |

## 5 布局

- **应用外壳：** 顶栏（标志、面包屑、主导航：项目 / 学习空间 / 面试记录），首版不做侧边栏。
- **内容容器：** `max-w-[1240px] mx-auto px-6 py-6`，区块纵向间距 16px。
- **主次两栏：** 主栏 `flex: 999 1 560px`、次栏 `flex: 1 1 360px`，父容器 `flex-wrap`，窄屏自动堆叠。
- 页面模式：

| 页面 | 布局 |
| --- | --- |
| 复盘详情 | 标题区（标题、版本信息、操作）→ 录音面板（播放器 + 时间轴）→ 转写（主栏）+ 反馈卡片（次栏）→ 相关技能 |
| 技能地图 | 按领域分组，`grid` 自适应列（每项最小 240px），顶部状态计数可筛选技能，每项显示技能名、来源和状态徽标。选择后可查看支撑当前状态的原话、资料或学习记录，筛选与选中技能可通过 URL 重开 |
| 模拟面试 | 单栏居中，最大宽度 720px；一次显示一个问题，作答中隐藏题号、总数与追问序号，结束后的问答记录显示主问题和追问序号；面试中不显示任何评价 |
| 学习空间 | 分步内容（主栏，正文最大宽度 720px），目录在桌面次栏，窄屏在正文上方选择步骤。默认看图听讲；课程图可在原处放大，数值图可展开原始数表。账户或课程内可按需打开课堂练习，有题时才出现作答区。主栏下方可围绕当前步骤继续课堂问答；课后自测可查看每次提交的回答与反馈，并手动完成学习。项目页可回看每节短课的问答和练习 |
| 回答对比 | 前后两栏等宽，评价要点逐行对齐；题目或评价规则版本不同时在顶部醒目提示 |

## 6 交互约定

- 默认使用 Server Component；只在需要状态或事件的叶子组件上加 `'use client'`。
- 课堂里的容量滑块同时支持键盘和精确输入。事件可以用按钮交换，也可以拖动；两种方式显示相同的逐步结果。默认先显示原有条件下的图和读数，关闭课堂练习仍能操作课件。
- 准备清单每项用小号次要按钮显示“查看 N 条依据”。展开后箭头朝上，资料名称、版本和“查看原文”放在对应引文上方。
- **反馈定位：** 点击反馈卡片或时间轴标记 → 高亮原话并滚动到可见位置，播放头跳到原话开始；点击转写中的句子 → 音频跳到该句。
- **默认少而精：** 只显示核验后保留或修正的反馈，信息不足的以中性样式显示，撤回的折叠。
- **加载：** 内容区用骨架屏；提交中按钮禁用并显示进行中的文字（如“保存中…”）。
- **后台任务：** 显示当前步骤和状态（排队中 / 处理中 / 等待你校对 / 完成 / 失败）；失败时给出原因和重试按钮；说明关闭页面不影响处理。
- **空状态：** 一句说明 + 一个下一步按钮。
- **错误：** 页面级错误用 `error.tsx`；表单错误显示在对应字段旁；toast 只用于操作结果的短提示。
- **危险操作**（删除项目、删除录音）需要二次确认。
- **表单：** Server Action + zod 校验，字段级错误提示。
- **对话输入：** 课堂问答等多行对话框按 Enter 发送、Shift + Enter 换行，输入法选词时按 Enter 不发送，并在输入框旁说明按键。

## 7 文案

- 界面使用简体中文；技术术语保留英文（Redis、P95）。中文与英文、数字之间加空格；标点用全角。
- **描述回答，不评价人：** 写“回答没有说明更新顺序”，不写“你不懂缓存一致性”。
- 信息不足统一写“信息不足 · 不作负面判断”；不能把“没有讲到”写成“不会”或“没做过”。
- 学习相关：完成课程写“已学习”，并提示“需要复测确认”，不写“已掌握”。
- 状态、问题类型、行动的名称以 [glossary.md](glossary.md) 为准。
- 按钮用动词短语：开始短课、重新回答、补充我的经历、查看前后对比。
- 时间写 `mm:ss`（如 01:14），日期写“11 月 18 日”，不在当年时加年份“2025 年 12 月 31 日”，需要钟点时写“11 月 18 日 09:05”（`formatDate` / `formatDateTime`，香港时间）。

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

## 10 禁止事项

| 禁止 | 检查方式 |
| --- | --- |
| 在界面代码中写死颜色：hex 值、Tailwind 调色板类（`bg-blue-500`）、任意颜色值（`bg-[#fff]`） | ESLint |
| 在组件中写 `dark:` 颜色类 | ESLint |
| 引入其他 UI 组件库、图标库、图标字体，用 emoji 当图标 | 评审 |
| 渐变背景、玻璃拟态、彩色左边框卡片、大面积阴影等装饰 | 评审 |
| 总分、百分制、排名、积分、连胜等打分或游戏化元素 | 评审 |
| 模拟面试进行中显示评价 | 评审 |
| 在页面中重复手写第 4 节已有的业务组件 | 评审 |

项目入口以准备目标输入框为中心，可选简历或岗位资料。项目内用连续的阶段导航标出当前位置，可进入的阶段链接到真实记录。准备路线按学习顺序展开，在宽屏旁列面试与资料入口。
