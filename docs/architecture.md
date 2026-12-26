# 架构设计

本文把 [实现方案](background/implementation-plan.md) 落到代码结构上。需求以原文为准；本文规定**怎么实现**。改变本文的结构性约定（分层、核心流程、数据流）需要新增 ADR。

## 1 系统总览

```
浏览器（Next.js 页面 / 客户端组件）
   │  Server Actions、Route Handlers（流式对话、上传、媒体下载、任务状态）
   ▼
src/app ──► src/server/next（会话 → ownerId、请求工具）
   │
   ▼
src/server/services（用例：权限、事务、编排）
   │            │                │               │
   ▼            ▼                ▼               ▼
agents/     pipelines/       retrieval/       jobs/（后台任务队列）
(planner,   (复盘、面试、     (知识卡片检索)      ▲
 interviewer, 课程生成核心)                       │  pnpm worker（独立进程）
 reviewer,      │                               │
 tutor)         ▼                               │
   └────► ai/ · speech/ · storage/（适配层，均有 fake 实现）
              db/（Drizzle schema + repositories）──► PostgreSQL
domain/（纯函数：状态机、路由规则、状态推导、指标）—— 任何服务端层都可调用
content/（岗位配置、知识卡片，只读文件）      eval/（评测数据与脚本，运行时代码不可读）
```

## 2 技术栈

见 [ADR-0002](decisions/0002-tech-stack.md)。要点：Next.js 16（App Router，未启用 Cache Components）、React 19、TypeScript strict、Tailwind CSS 4、PostgreSQL 17 + Drizzle ORM、zod 4、Vitest、pnpm、Node 22；大模型只用 DeepSeek，通过官方 `openai` SDK 调用（[ADR-0003](decisions/0003-llm-deepseek.md)）。

## 3 目录结构

```
src/
  app/                    路由：页面、layout、route handlers、server actions（保持很薄）
  components/             UI 组件（按功能分子目录，如 components/review/、components/lesson/）
  hooks/                  客户端 hooks
  lib/                    同构工具与类型（前后端共享的 zod schema、格式化函数）
  server/
    env.ts                环境变量唯一入口
    next/                 唯一可以依赖 Next.js 的服务端目录：读取会话、requireOwner()、请求工具
    services/             用例层：每个函数第一个参数是 ServiceContext（含 ownerId）
    domain/               纯业务逻辑，无 IO：对话状态机、追问上限、行动路由、技能状态推导
    pipelines/            与持久化解耦的核心流程：复盘、面试轮次、课程生成（产品与评测共用）
    agents/<agent>/       planner / interviewer / reviewer / tutor：提示词、输出 schema、调用函数
    ai/                   模型适配层：结构化生成、流式文本、调用记录、FakeLLM
    speech/               ASR / TTS 适配层与 fake 实现
    retrieval/            知识卡片加载、段落切分、检索
    content/              岗位配置与知识卡片的加载和校验
    storage/              文件存储适配层（本地磁盘实现）
    jobs/                 后台任务：队列、认领、心跳、处理器注册、worker 入口
    db/
      schema/             Drizzle 表定义（每个聚合一个文件，index.ts 汇总导出）
      repositories/       数据访问函数，强制 ownerId 过滤
content/
  roles/<roleId>/         岗位配置（YAML），见 content/README.md
  knowledge-cards/        知识卡片（Markdown + frontmatter）
eval/                     评测数据、标注、隐藏事实、运行脚本、结果（见 eval/AGENTS.md）
drizzle/                  数据库迁移（drizzle-kit 生成，已应用的迁移不得修改）
scripts/                  开发与维护脚本（TypeScript，用 tsx 运行，必须跨平台）
docs/                     文档
```

尚不存在的目录在对应任务中创建，创建时遵守上述位置。

## 4 分层与依赖方向

依赖只能从上往下。下表中标注“lint”的规则由 `eslint.config.mjs` 强制执行，违反时 `pnpm lint` 失败。

| 位置 | 可以依赖 | 不可以依赖 |
| --- | --- | --- |
| `src/app/**` | services、`server/next`、components、lib | `server/db`、`drizzle-orm`、`pg`（lint）；服务商 SDK（lint） |
| `src/components/**`、`src/hooks/**`、`src/lib/**` | lib、其他组件 | 任何 `@/server/**`（lint）；服务商 SDK（lint） |
| `src/server/next/**` | `next/*`、services | 服务商 SDK（lint） |
| `src/server/**`（除 next、ai、speech） | 同层其他服务端模块 | `next`、`next/*`、`server/next`（lint）；服务商 SDK（lint） |
| `src/server/ai/**`、`src/server/speech/**` | 服务商 SDK | `next/*`（lint） |
| 所有 `src/**` | — | `eval/**`（lint） |
| `eval/**`、`scripts/**` | `src/server/**`（pipelines、agents、content 等） | — |

另外两条无法完全用 lint 表达，靠评审把关：

- 带 `'use client'` 的文件不得导入 `@/server/**`（放在 `src/components` 下即由 lint 检查；`src/app` 下的客户端组件需自觉遵守）。
- 运行时代码不得通过 `fs` 读取 `eval/` 下的文件；公共检索资料和提示词内置示例来自 `content/`。个人面经按 ADR-0021 在业务服务中按账户和项目筛选，只能用于相符的练习。M1-04 的泄漏检查脚本会做文本层面的兜底。

`src/server` 核心不依赖 Next.js，是为了让同一份代码在三个地方运行：Next.js 服务端、`pnpm worker` 后台进程、`eval/` 评测脚本与 Vitest 测试。

## 5 核心设计原则

1. **程序控制流程，模型提供内容。** 状态转换、追问上限、结束条件、权限、保存和引用校验都由程序完成；模型只产出问题内容、判断草稿和讲解。模型的建议违反规则时，程序覆盖它并记录原因。
2. **核心流程与持久化分离。** `src/server/pipelines/` 中的函数接收完整的内存输入（上下文、依赖的适配器），返回结构化输出，不读写数据库。`services/` 负责加载数据、调用 pipeline、保存结果。评测脚本直接调用同一个 pipeline，从而保证“被评测的就是产品里运行的”。
3. **所有模型输出都经过 zod 校验。** 校验失败按策略重试（默认 1 次）；仍失败则作为失败记录保存，不把未校验的内容写入业务表。
4. **外部服务一律走适配层，且都有 fake 实现。** fake 实现是确定性的，用于单元测试、本地开发和 CI；`AI_PROVIDER=fake`、`SPEECH_PROVIDER=fake` 时整个应用可离线运行。
5. **可追溯、可重放。** 每条反馈都能回到原话、转写版本、评价规则版本、知识卡片版本、模型和提示词版本。所有会改变结果的输入都被记录。
6. **不伪造精度与事实。** 时间戳不足时只显示实际可用的范围；候选人没讲到的内容不能推断为“不会”或“没做过”；简历中出现的技能在得到回答证据前保持“待验证”。

## 6 身份与数据隔离

- 账户使用 Better Auth 和 Drizzle。开发阶段用邮箱与密码自助注册，试用部署的注册策略见 [ADR-0005](decisions/0005-development-registration.md)。`src/server/next/auth.ts` 提供 `requireOwner()`，从会话取得 `ownerId`（即 `users.id`）。未登录访问个人页面时跳转到登录页，账户资料 API 返回 401。
- services 的统一签名：`fn(ctx: ServiceContext, input)`，其中 `ServiceContext = { ownerId: string; db: Db; ... }`。**ownerId 只能来自会话或后台任务记录，绝不能来自请求参数。**
- repositories 的每个读写函数都要求 `ownerId` 参数，并在 SQL 中过滤。按 ID 读取他人资源时返回“不存在”（404），不暴露资源是否存在。
- 后台任务记录自己的 `ownerId`，处理器用它构造 ServiceContext，恢复执行时仍使用原用户权限。
- 媒体文件只能经过鉴权的 route handler 下载，不放进 `public/`。
- 每个涉及用户数据的新功能都要有“另一个用户读不到”的测试。

## 7 模型适配层（`src/server/ai/`）

大模型只用 DeepSeek，通过官方 `openai` SDK 调用 Chat Completions。网页按登录会话、worker 按任务记录取得 `ownerId`，适配层在每次请求前读取该账号当前的个人 Key，直连 DeepSeek 官方端点。缺少个人 Key 时，`AI_PROVIDER=deepseek` 返回可处理的凭据错误，`fake` 提供离线演示。独立评测和接口检查由运行者在进程中提供凭据。[ADR-0003](decisions/0003-llm-deepseek.md) · [ADR-0023](decisions/0023-personal-deepseek-keys.md)

业务代码通过以下两个入口调用模型。

```ts
generateStructured<T>({ purpose, prompt, messages, schema, example, ctx }): Promise<LlmResult<T>>
streamChat({ purpose, prompt, messages, ctx }): ReadableStream<string>
// LlmResult = { output, usage, costUsd, latencyMs, requestedModel, responseModel, systemFingerprint, promptRef }
```

- **结构化输出：** DeepSeek 只支持 `json_object` 模式，不支持 JSON Schema 约束。`generateStructured` 负责在提示词中附上由 zod schema 生成的格式说明和示例、设置 `max_tokens`、处理空白内容和截断（`finish_reason = 'length'`），最后用 zod 校验；失败按策略重试（默认 1 次）。
- 首次真实调用已验证思考模式与 `json_object` 可以一起使用。适配层按用途设置并记录 `reasoning_effort`。思考模式下省略 `temperature`。见 [ADR-0003](decisions/0003-llm-deepseek.md)。
- **参数集中配置：** 模型名来自 `DEEPSEEK_MODEL`，所有用途使用同一个模型；`reasoning_effort`、`max_tokens` 等按 `purpose` 在 `src/server/ai/config.ts` 中配置（如 `review.generate`、`review.verify`、`review.direct_baseline`、`interview.follow_up`、`lesson.generate`、`tutor.chat`），业务代码中不散落字面量。直接提示基线与复盘流水线必须使用相同的模型和生成参数。
- **调用记录：** 每次调用写入 `llm_calls`：purpose、请求的模型别名、响应中的 `model` 与 `system_fingerprint`、参数、PromptRef、缓存命中/未命中输入 token、输出 token、思考 token、成本、耗时、调用时间、状态、关联实体、所属用户或评测运行 ID。评测的成本和耗时统计以此为准。
- **成本：** 价格表（含核对日期和来源链接）放在配置中，按调用时间区分 UTC 高峰与低谷价格。
- **FakeLLM：** 按 `purpose` 预设脚本化响应，能模拟空白内容、截断和非法 JSON，供测试覆盖失败路径。
- 服务端用会话或任务的 `ServiceContext` 写入用户调用记录。独立运行脚本提供 `evalRunId` 和 `recordCall` 来收集同一种记录。`beforeCall` 可在每次尝试前执行限额检查。`generateStructured` 返回成功这一次的用量，统计总成本时按 `invocationId` 汇总全部尝试。
- 静态系统指令放在 `prompt.template`，用户内容放在 `messages`。结构化调用的 `PromptRef` 对统一换行后的指令、schema 和固定示例计算 SHA-256 并截取前八位。流式接口逐块返回回答正文，收到结束标记和末尾用量后完成记账。流被截断或取消时保存已收到的元数据。
- 不实现服务商注册表或多服务商配置系统。

## 8 Agent 实现规范（`src/server/agents/<agent>/`）

准备清单由 `planner.prepare` 后台任务生成。模型收到岗位技能目录、简历和岗位描述，返回技能、优先级、练习建议与引文。程序逐条校验技能归属和引文，定位原文后再检索可选的延伸阅读。开发阶段该用途开启思考，使用 `low` 和 8192 个最大输出 token，成功调用的实际参数保存在 `llm_calls`。离线模式用相同输入和校验规则生成演示清单。

复盘后的行动排序由 `review.plan_actions` 后台任务调用 `planner.rank_actions`（O1-17，ADR-0028）。有行动的复盘发布时在同一事务里排队。程序先按技能合并学习建议，再把准备路线和合并后的行动交给模型，模型只返回顺序和每项一句理由，schema 要求每项恰好出现一次，理由里不能出现行动的内部编号（如 `A1`），提到另一项时写它的技能名称。结果连同路线快照存入 `action_plans`。排序完成前或失败时，页面按程序的默认顺序（路线位置、先学再重新回答、题目顺序）显示。复测补上的判断也由程序完成，不交给模型。

本项目的“Agent”是**职责不同的模型调用角色**：每个 Agent 有自己的提示词和输出 schema，由程序决定何时调用、传入什么上下文、如何使用输出。它们**不是**自主决定下一步的工具调用循环。因此：

- 不实现通用 Agent 运行时，不引入 Agent 框架（LangChain、CopilotKit、pi-agent-core 等）。
- 不让模型通过工具调用自行查库、检索或推进流程；检索、加载上下文、状态转换都由 services / pipelines 完成后再把结果交给模型。
- 典型形态：一次结构化调用（规划、面试官决策、课程生成），或程序串起的两次调用（复盘的生成 + 核验）。教学 Agent 的课堂问答是带上下文的流式对话，同样不使用工具。
- 确实需要工具调用的新功能，先写 ADR 说明理由。

```
agents/reviewer/
  prompts.ts      提示词模板：导出 { id, version, render(vars) }，纯 TS，类型化变量
  schema.ts       zod 输出 schema（也导出 TS 类型）
  index.ts        对外函数：类型化输入 → 校验后的输出 + 调用元数据
  *.test.ts       使用 FakeLLM 的测试
```

- **提示词版本化：** 修改提示词内容必须提升 `version`。运行时记录 `PromptRef = <id>@<version>#<内容哈希前 8 位>`，哈希可以发现“改了内容没改版本”。实验冻结后，冻结清单中的提示词不得修改（见 evaluation-protocol.md）。
- 四个 Agent 使用独立的提示词和输出 schema，共享的上下文（岗位配置、简历/JD 版本、问答记录）由 services 组装后传入；Agent 不自行查库。
- 面试官提示词按实现方案第 3 节从零编写：允许并鼓励追问原因、方案取舍、个人贡献和结果；不得把候选人没说过的经历当作已知事实；面试中不评价回答。不要参照通用的角色扮演提示词（它们通常禁止追问理由，见 openmaic-reference.md）。
- 提示词中的示例只能来自 `content/` 或开发集，不能来自测试集。

## 9 关键流程

### 9.1 模拟面试（程序控制的状态机）

[ADR-0029](decisions/0029-practice-continuity.md) 在开场时由 `services/interview-practice.ts` 读取本项目的准备清单、路线、技能证据和最近 24 场结束的模拟。仅统计已答主问题。由 `domain/interview-plan.ts` 安排不同方向和提问角度，面试官只为已选主题生成题目。用户指定的私人考点另查当前归属和可用性。完整面试和只练一题复用同一流程，原题复测仍走 9.6。

[ADR-0032](decisions/0032-project-practice-scope.md) 为有路线的项目限定新面试范围。先选出路线内技能和当前启用的手选考点，再按清单及历史记录排序。每个有效技能最多排一次，题量设置是上限。路线题的主问题和追问共用本项练习及对应评价点。旧版固定岗位项目仍可按原岗位目录选题。

[ADR-0033](decisions/0033-interview-coverage-and-review.md) 将同一职责的多种练法归在一起，选题时优先覆盖不同职责和过去答得少的职责。再用当前清单中 JD 引文的位置识别可能重复的要求。路线主问题与追问各限 160 字。出题重试时只附加预设的修正提示，并记录单独的 PromptRef。

状态定义在 `src/server/domain/interview-state.ts`：

```
not_started ─► asking ─► awaiting_answer ─► deciding ─┬─► asking（追问，followUpIndex+1）
                  ▲                                    ├─► asking（下一个主问题）
                  └────────────────────────────────────┘
                                                       └─► completed
任意状态 ─► abandoned（用户放弃）
```

- 学习规划 Agent 根据岗位配置、简历和 JD 规划考察方向与顺序（`interviews` 保存所用版本）。面试官可参考模板，也可根据岗位通用职责、JD 或当前回答直接提出新主问题。简历未提及的内容可作假设场景，询问个人经历时以候选人实际提供的信息为依据。详见 [出题约定](decisions/0006-interview-question-generation.md)。
- `deciding` 时面试官 Agent 返回 `{ decision: 'follow_up' | 'next_question', question?, targetCriterionIds, rationale }`。程序检查：追问次数已达上限（默认 2）或问题已用完时强制换题/结束。
- `createInterviewState(role, plan)` 接收顺序已定的考察方向，每项包含 `focus` 和可为空的 `skillIds`。计划长度决定主问题数。会话固定岗位、模板和评价规则版本。面试官同时收到当前主问题序号、总数和已发生的问答，可直接问与方向有关的技能原理，并顺着上一次回答改变一个条件。引用「简历写了」的技能时须附简历原话。每次主问题只传入该方向对应的要点及最多 3 个参考模板。逐字复用已提供的模板才关联其 ID；原创问题和新话题允许没有模板或要点。
- 调用方用 `advanceInterview` 开始、提交回答或放弃，用 `runInterviewStep` 执行待出题或待判断的一步。每步返回新的可序列化状态，保存后再发起下一步。模型失败时可从原状态重试。已接受的追问直接使用决策中保存的题面。每次模型调用可按 `invocationId`、`attempt` 和 `promptRef` 回溯。
- 个人经历题的 `basis` 引文须来自简历或既有回答；追问的 `answerQuote` 须能在最近一次回答中逐字找到。面试页面只展示题面。到达上限时直接换题或结束，省去一次判断调用。决定记录区分程序动作与模型建议，并保留已有的内部理由及超限原因。最后一个方向也可追问，决定换题且计划已耗尽时才正常结束。用户放弃时保留已有问答。
- 文字面试从项目页开始。按账户设置安排主问题数和每题追问上限，默认值分别为 3 和 2。场次创建后固定计划和上限。优先取当前简历、JD 和岗位版本对应准备清单中按优先级排列的前两个方向，其余从岗位技能中轮换补足。资料和清单均可选。每次出题或决策以场次与状态版本建立后台任务；刷新只读取已保存的进度。提交时核对问答序号，状态版本检查防止过时的模型结果覆盖已经结束的场次。
- 提前结束保留已展示的问题与已提交的回答。结束事务有独立作答时同时创建复盘任务，未回答的题保持空回答。带上当前回答提前结束时，同一事务校验并保存当前文字或已校对录音，再结束场次。未提交的文字和录音请求保存在当前标签页。
- 回答方式：文字，或录音（点击“回答完毕”后上传，转写后作为回答文本）。题目可用 TTS 播报。
- [ADR-0030](decisions/0030-guided-practice.md) 允许完整模拟从等待回答直接跳到下一个主问题，若已到最后一题则结束。程序记录跳过，题面保留，回答为空。单题练习通过服务端记录该题已查看的最高提示级别，再展示题目考察方向或对应答题要点。看过提示的单题作答仅用于回看。正式模拟过程中不展示评价。
- 模拟面试同样产出 `transcript_revisions(kind='mock')` + `utterances` + `qa_items`，与外部录音共用后续流程。

### 9.2 外部录音处理（后台任务）

```
上传（确认授权）→ 保存 media_asset + 创建 transcription 任务
  → [可选] 转码为单声道 16kHz（ffmpeg）
  → 提交异步转写：先查 transcripts 是否已有 providerTaskId，有则跳过提交
  → 保存 providerTaskId（提交后立即持久化）
  → 轮询（退避）→ 保存原始结果 + 生成 raw 版本的 utterances
  → 无发言时保留原始版本，任务结束于 raw_empty，提示重新上传
  → 有发言时进入 awaiting_user：用户确认候选人说话人、修正术语、调整发言拆分和问答边界
  → 保存 corrected 版本（新 revision，原版本不变）
  → 用户确认可分析内容 → 创建复盘任务（引用该 revision）
```

- 同一 `media_asset` 只对应一条 `transcripts`（唯一约束），保证只转写一次。
- 提交和保存 `providerTaskId` 之间崩溃的窄窗口：服务商支持客户端请求 ID 时必须使用；否则记录告警，由人工处理，不自动重复提交。
- 服务商只返回块级时间时，`timingPrecision='chunk'`，界面按块范围定位，不生成虚假的逐句时间。

网页上传入口使用 `PUT /api/projects/[projectId]/recordings/[interviewId]`。同一次上传重试沿用同一 ID，媒体、场次、转写记录和后台任务在一个事务中保存。原录音保留供回放，worker 仅在需要时生成临时 WAV。服务商仍在处理时，任务按 2–30 秒退避释放 worker；已取得的任务 ID 始终用于续查。服务商提交结果不明时，任务停止并提示人工核对。原始发言完成入库后等待用户校对。

面试页从当前保存的主问题或追问取得朗读文本，沿用账户音色和语速。试听与播题使用同一 TTS 适配器，接口支持 WAV 分段读取。[账户与播放行为](decisions/0012-interview-narration-settings.md)

#### 转写适配层

服务和 worker 从 [asr.ts](../src/server/speech/asr.ts) 获取转写适配器。调用方传入已按用户权限取得的单声道 WAV。录音用 `submit` 提交一次并保存返回的 `providerTaskId`，后续请求或进程调用 `collect` 查询同一 ID。状态为处理中、已完成或终止失败。网络或结果下载暂时失败时，保留任务 ID 供续查。

模拟面试按题录音。浏览器在「回答完毕」后上传单声道 WAV，服务端在当前用户、项目、面试和题号下保存录音请求 ID。刷新后用同一 ID 续查。用户确认提交的文字进入面试与复盘，原始识别结果保留在录音记录中。复盘可以回放整段回答，文字高亮继续按校对后的原话定位。


百炼北京区文件转写使用 `qwen-audio-3.1-asr-flash-filetrans`。短回答调用 `transcribeShortAnswer`。它使用同一文件转写 API，提交后先等待调用方保存任务 ID，再等待结果。单次最多查询十次，仍在处理时返回任务 ID 和处理中状态。调用方也可直接传入已保存的 ID。短回答关闭说话人分离，外部录音打开分离并由服务识别人数。

完成结果含服务商的原始结果与顺序编号的发言。说话人标签独立于角色，角色初始为 `unknown`。有完整句段起止时记为 `segment`。仅返回整段文字与原始文件时长时记为 `chunk`，范围覆盖整个文件。缺少可用边界时记为 `none`，两端均为空。静音可返回零段发言。

`SPEECH_PROVIDER=fake` 支持离线运行。用百炼北京区时设为 `aliyun` 并提供 `DASHSCOPE_API_KEY`，使用专属域名时一并设置 `DASHSCOPE_WORKSPACE_ID`。冒烟命令读取进程环境与本机配置，录音和结果写在 Git 忽略的本地目录。用一个新样本名提交，再按同名样本续查。

~~~sh
pnpm smoke:speech asr-submit interview-demo path/to/mono.wav
pnpm smoke:speech asr-collect interview-demo
pnpm smoke:speech asr-short answer-demo path/to/answer.wav
pnpm smoke:speech asr-short answer-demo
~~~

### 9.3 复盘流水线（`src/server/pipelines/review/`）

```
1 组装上下文：岗位配置@版本、评价规则@版本、简历/JD 版本、转写版本中的问答与相关对话
2 检索：按问题、回答和技能标签检索知识卡片段落；保存检索快照（段落 ID、分数、卡片版本）
3 生成：复盘 Agent 输出 draft findings（结构化）
4 程序校验：utteranceId 存在且属于候选人发言；原话能在发言文字中定位（得到字符区间）；
           criterionId 属于当前评价规则；引用的段落在检索结果中。不通过的条目标记无效并保留原因
5 核验：复盘 Agent 的核验提示逐条判断 keep / revise / withdraw / insufficient_evidence，并给出原因
         规则：“没有讲到”不能推断为“不会”或“没做过”；依据不足时撤回或标记信息不足
6 输出：draft 与 verified 两个版本都保存；后续行动按问题类型路由（domain 纯函数）；
       音频范围由发言的时间信息推导，不由模型生成
```

逐题入口为 [`runReview`](../src/server/pipelines/review/index.ts)。调用方传入已按用户隔离的单个问答、同一转写版本的相关发言、所用简历和 JD 版本，以及对应岗位配置和知识卡片。核心不查库。程序校验版本、发言归属与问答边界，以本题问题和已确认的候选人回答检索。没有可分析的候选人回答时，结果为 `no_candidate_answer`，不发起模型调用。

草稿和核验各调用一次，保留各自的 PromptRef、模型、参数及调用标识。程序为每条草稿分配本次问答内的 `draftId`；核验必须覆盖每条草稿一次。原始提议和程序发现的错误保留供排查。引用至少包含一处本题回答，也可以附上相关对话中的候选人原话。程序按原文计算 UTF-16 左闭右开区间；同一发言中出现多次的短引文需要换成可唯一定位的片段。段落引用从本次检索快照解析到卡片版本。录音范围只使用已有的逐段或分块边界，文字回答不产生音频定位。

知识错误须锚定本轮错误断言，并由适用资料或可独立复算的用例支持。用例保存题设、步骤与矛盾，核验调用须给出独立复算。无段落时来源列表为空，报告单列模型推演。见 [ADR-0016](decisions/0016-review-demonstration.md)。

核验保留或修改的条目须通过全部引用检查。修改后重新定位所有证据；引用问题仍在时，最终裁决为信息不足，另保留模型的原始裁决。后续行动由有效问题类型决定。正向证据以 `issueType: null` 表示；正向、撤回及信息不足的裁决均不创建学习行动。一个已核验的具体上下文问题可给出澄清建议。

- [直接提示基线](../src/server/agents/reviewer/direct-baseline.ts) 与 `runReview` 接收同一 `ReviewInput`，共用岗位、简历、JD、当轮问答边界和对话。基线通过 `review.direct_baseline` 直接调用一次模型；评价要点、检索和独立核验由完整流程使用。两组遇到空白或未经确认的候选人回答均跳过调用，失败尝试由适配层记录。
- 两个入口都返回 `findings`，每项含 `issueType`、`claim`、`suggestion`；正向反馈的问题类型和后续建议为空。完整流程只从核验后有效的判断提取这三个字段，原始草稿、裁决、引用及检索快照另行保留。基线的指纹、PromptRef、参数和用量同样可回查。
- 复盘任务带幂等键（`review:<revisionId>:<rubricVersion>:<promptRefs>`），重试不会重复创建报告。
- 开发环境可通过 `DEEPSEEK_REVIEW_MAX_TOKENS` 调整输出上限，默认 16384。生成、核验和直接提示基线共用同一设置。逐题调用保留实际参数，便于区分本地恢复时采用的不同上限。
- Worker 也接收早期文字面试入队的三个来源 ID。首次执行时固定 PromptRef 和评价规则版本，新旧入口按同一幂等键归档。每场根据剩余题数和重试次数并行复盘，最多四题，每题独立生成和核验。数字结论由 `quantityError` 核对原文和单步等式。按题序保存检索快照、调用和判断，重试时复用已保存的结果。
- 同一主问题下，追问可引用到本题为止的已有对话。归档的技能标签属于主问题；追问按实际问答在该岗位检索资料，从当前版本的有效评价要点中选择适用项。草稿和修订后的判断都须带本轮题干引文，校验其属于当前问答，同时定位本次回答原话。无适用要点时允许无反馈。报告完成时统一发布技能观察与学习任务。
- 修改转写后重新复盘会生成新报告；旧报告继续引用旧版本。
- 学习空间从当前账号未归档项目的 `learning_tasks` 读取待处理行动。与面试记录共用最新报告的选择规则，优先取转写版本号较高的已完成报告，再按报告完成时间排序。每条行动链接到原报告的核验反馈和回答引文。新版复盘发布后，旧版的建议仍可在旧报告内回看。

复盘页为单条反馈提供事后补充。保存自述与 `review.supplement` 入队在同一事务内完成。Worker 读取原版问答与反馈，按原文校验补充引文，追加后续分析。一次分析只处理用户选中的补充；后来的同题复测还会读取该题历次补充的固定快照。详见 [ADR-0014](decisions/0014-review-supplements.md)。

### 9.4 检索（`src/server/retrieval/`）

- 知识卡片按段落切分，段落 ID 稳定：`<cardId>#p<n>`。卡片内容变化时提升卡片 `version`。
- 默认采用确定性的词法检索：先按技能标签过滤，再用 BM25 排序（英文按词、中文按字二元组切分），分数相同按段落 ID 排序。这样结果可复现，适合实验。
- 服务端入口 `retrievePassages(roleId, { query, skillIds, limit })` 返回可序列化的检索快照。调用方可将当前问题与回答按顺序用换行拼入 `query`。此入口限定单一岗位，给出多个技能时取并集，省略技能时使用该岗所有段落。路线备课另有按教学目标选取公开资料的入口。
- `bm25-v1` 在筛选后的段落集合上计算文档频率和平均长度。文本先做 NFKC 规范化并转为小写，连续汉字生成相邻二元组，独立的一个汉字保留为单字。查询词去重，正文词频参与打分。参数为 `k1=1.2`、`b=0.75`，IDF 为 `ln(1 + (N - df + 0.5) / (df + 0.5))`。只返回正分结果，默认最多 5 段，同分按段落 ID 的字典序排列。[BM25 参数与 IDF](https://lucene.apache.org/core/9_12_1/core/org/apache/lucene/search/similarities/BM25Similarity.html)
- 快照带查询文字、技能、条数上限、算法版本和有序命中列表。每个命中包含原段落、分数、卡片标识与版本、资料来源和查阅时间。后续复盘可直接使用保存的文字，即使卡片另有新版也能核对旧引用。[可复现的检索示例](../content/README.md#知识卡片的编写与检索)
- 若需要向量检索，在 ADR 中说明理由后再加 pgvector（数据库镜像已包含该扩展）。

### 9.5 学习空间与短课（`src/server/pipelines/lesson/`）

项目和学习空间从同一份短课记录选出最近未完成的课。阅读位置负责打开步骤，完成记录负责区分继续与回看，技能证据决定是否需要复测。项目主页按实际记录推荐本次可以练的内容。仍有其他待练考点时，默认建议跳过已复测的考点。手动选题不改变已保存的路线，见 [ADR-0031](decisions/0031-project-navigation.md)。

新建准备路线由 `planner.intake` 按目标和资料独立规划，`planner.match` 再匹配可选岗位与等价技能，项目保存两次调用的来源。综合准备时，路线根据简历自述的相关技能安排概念、机制和应用，沿同一个技能串起来。声明的熟练度只用于选择深度；用户明确指定的专项优先。目标里粘贴的简历和岗位描述由 `planner.intake` 逐字摘录后保存为第一个版本。首场面试前，项目页列出这些摘录请用户核对是否完整。目标足够长却没有摘出内容时，项目页和资料区明确提示未识别。用户可以载入目标原文，删去无关部分后保存为新版本。

保存新版简历或岗位描述时，在同一事务登记 `project.intake` 任务。按账户、项目和两份资料的当前版本去重。任务在规划前和发布时核对版本，发布时锁定项目行，先归档旧快照，再切换路线并按需申请准备清单。未发布期间禁止按旧路线开新场。已开始的面试、已排队的短课和源于复盘的补强沿用各自记录的版本。

教学 Agent 为一个项目中的一个技能生成短课。面试前传技能 ID。面试后传复盘和 finding 的 ID，服务从本账户的已发布报告读取题干、已核验的知识缺口、回答原话和学习任务。路线来源还从项目快照取出具体练习和评价点。按路线练习在各公开岗位库统一检索。已有技能的匹配资料优先保留，出现相关的跨领域候选时，由教学角色按本课判断选出有用的段落。资料不足可以直接讲解。任务固定候选，成课保存选材结果和实际引用。[备课选材](decisions/0022-lesson-source-selection.md)

- 已登录的调用方向 `POST /api/projects/[projectId]/lessons` 提交 `{kind: "skill", skillId}` 或 `{kind: "finding", reviewId, findingId}`。返回 202 和 `jobId`、`lessonId`、`path`。完成后可在返回的项目内地址阅读。
- Worker 生成步骤、讲解词和图示，原始学习意图可以明确要求只看图。新课首步有插图，整节可含零道题；需要独立练习时可留一道随堂或课后选做题。旧课可读取原有全部题目。图依照实际讲授的内容生成，支持流程图、时序图、折线、分组柱形与版式对照。流程图和时序图保存节点、连线或消息数据，由 `src/lib/diagram-layout.ts` 计算布局、`src/components/lessons` 中的 SVG 组件按设计变量绘制；旧课的 Mermaid 源码读取时转换成同样的数据（ADR-0027）。图形的结构和数据由 zod schema 校验。[图示设计](decisions/0013-lesson-generation.md)
- 课程页是舞台式课堂（O1-21，ADR-0024）：步骤仍由地址 `?step=` 决定，深链和服务端渲染的图示不变。播放规则是 `src/lib/classroom-player.ts` 的纯函数：空闲、播放、暂停、问答四种状态；每步停留到音频播完或按字数估算的时间到（取较晚者）；遇到先作答的题、可操作课件和最后一步时停下。播放器只在浏览器里，不写业务数据；先作答的步骤在作答前不把讲解词发给浏览器。
- 讲解逐句播放（O1-23）：`src/lib/narration-sentences.ts` 断句、校验每句的 `focus` 是否指向本步图中实际存在的节点或消息，并由“当前第几句”算出流程图显示哪些节点、时序图显示前几条消息以及高亮哪一项：按图中节点和消息的先后，展开到已讲到的最远一项（之前的一并显示），还没讲到第一项时只显示它之前的部分，最后一句显示整幅图。跳句、重听和续播都按句序号重新计算画面；不播放时显示完整的图。朗读接口按 `sentence` 序号合成单句，服务端和浏览器用同一个断句函数；播放当前句时预取下一句。
- 生成期间，课程页按任务的 `step` 和检查点里的计数（是否已有备课和选材、修改轮数、是否检查过选做题）显示当前阶段，不向页面传草稿内容。已用时从本次尝试开始计算（`run_after`），参考用时取本账户最近成功生成的短课的中位数。
- 项目、来源、岗位和评价版本、提示词、生成参数及材料共同决定幂等键。后台任务在原有来源上恢复，发布前独立审课，最多两轮修订，每次复审待发布的稿件。两轮后仍有意见时，发布最后一版评价要点都找到讲解的稿件，剩余意见作为审课备注随课保存；没有这样的稿件才算质量未通过。服务中断保留检查点，学员可以继续生成。[发布条件](decisions/0025-publish-lessons-with-review-notes.md)审校为路线评价点找到正文、图或可选练习中的证据。课程保存实际发布版本的模型和 PromptRef、检索快照和逐步引用。
- 编课前固定调用 Tutor 选择这节课要学员自己做的判断，并考虑有没有值得再试的新条件。最后的独立审题只比较实际题面与讲解，决定保留或省题，判断与模型调用随任务检查点保存。[备课与审题](decisions/0019-lesson-independent-judgment.md)
- 备课可以为本节选调容量或换事件顺序。编课和修订都须交付选定的课件，滑块与拖动只改变浏览器当前的示范。服务端审课和课堂控件共用程序计算的队列和对象状态。默认条件直接可读，实际操作自愿。[互动课件](decisions/0020-interactive-lesson-visuals.md)
- 备课也可以选 `widget`（O1-25，[ADR-0026](decisions/0026-model-generated-html-widgets.md)）：编课稿在最需要亲手操作的一步写 `widgetPlan`（类型和要演示什么），整节课最多一个。初稿之后，`tutor/widget.ts` 单独调用一次 `lesson.widget`，模型返回完整 HTML、一句说明和每句讲解的指令（显示、高亮、注释、设置状态）。`domain/lesson-widget.ts` 检查大小、文档结构、内嵌配置（`widget-config`，含初始状态、一句状态摘要和讲解可以指向的元素，每个元素须在页面中存在）、`PrepLoop.register` 桥接和脚本语法；含外部地址、跳转、表单、`eval` 或联网调用的直接拒绝。讲解指令只保留指向已声明元素和状态键的项。组件存入检查点，审课以 `step-N.widget` 字段读它的标题、说明、初始状态和可指向元素，不读代码；只引用组件的审课意见会去掉组件，不触发修订。组件只属于为它生成的那一步：修订稿把 `widgetPlan` 换到别的步骤（位置和标题都变）时，不再使用这个组件；同一步里改了计划措辞时保留组件，由复审读它的配置决定去留。生成失败、校验不通过、被审课去掉或随修订失效时，这一步保留静态图示或正文，课程照常发布。发布的组件记录生成它的模型和 PromptRef。
- 课堂在沙箱 iframe 中运行组件（`sandbox="allow-scripts"`，不加 `allow-same-origin`）。`src/lib/lesson-widget.ts` 拼装文档：内容安全策略（`default-src 'none'`，脚本和样式只能内联，图片和字体只能用 data URI，`connect-src 'none'`）放在组件标记之前，随后是当前主题的设计变量、错误捕获、内存版 storage 垫片和消息桥。课堂只接受来自该 iframe 的消息（核对 `event.source`）并用 zod 校验；组件 6 秒内没有报告就绪、报错或空白时显示静态图示。讲解逐句发送指令：顺序播放时只加当前句的指令，开始、跳句和重听时先重置组件再重放到目标句（`widgetCommands`，纯函数），停止时全部显示。组件回报的状态摘要随课堂提问一起发给助教，只作数据。本站目前没有自己的内容安全策略，以后加上时要确认 srcdoc 继承的策略仍允许组件的内联脚本。
- 审课按首次口播列出外文名称，把操作原理与普通名称分开。若专业词在同一句内还听不到具体含义，追加修订。对明确点名“多得到或少丢了某项”的讲稿，审课列出双方项目和原稿声称的差别，程序核对具体名称。对照两个单独的状态值走原有审课流程。
- 路线短课按项目快照的顺序取得紧邻的前后任务。备课、授课与审题可以对照前一节已发布的正文、图和公开题面。入队时固定上一节的版本或缺席状态，重跑使用相同材料。统计表述和跨课重复分别在成稿审校中记录，需修订的判断必须能指向实际稿件的原话。
- 若本节决定取决于观察后还可能发生什么，备课写出具体判断。审课分别核对两种顺序：事情在查看后才完成，以及事情在查看前已发生、记录后来才可见。每个适用分支须指出讲稿中的原句；备课明确要教时，证据须落在口播。缺少相关解释时按原有修订流程重新审课。一般课程可以跳过这一检查。
- 同一行动在路线、图解或口播中多次出现时，审课选两段原话，把同一组事实分别代入，核对各自是否允许行动。若结果不同，修订意见须引用造成差异的讲解。术语另按朗读顺序复核，学员第一次听到它时，应能从已听到的解释或紧接的一句话知道它在当前情境指什么。
- 新编和修订的短课将第一段口播留给当下的决定，最多 95 个字符。后来的证据和完整条件在后续步骤解释。审课同时听实际操作是否具体，包括应向谁核实哪件事。课堂问答可引用老师实际讲过的口播来解释，普通答疑先由同一个 Tutor 核对路线原题、当前小题和学员明确补充的条件。若要从一件事推断另一件事，确定的关联须带能逐字定位的题设依据，缺约定就保留未知。这类答复只收到题干与核对结果，免受讲义示例、其他系统或助教先前猜测的影响。定义、读图和重述讲解仍能使用课程材料。索取练习提示时仍只提供公开题面。
- 默认阅读模式直接显示正文、图和朗读，最后一步即可完成。账户偏好开启后才显示选做题，首次偏题只回一条提示。完整解析须在主动揭晓、充分作答或按提示再次提交后显示。两种模式都可使用课堂问答、保留旧课程与原题复测链接。[课堂练习决定](decisions/0018-reading-first-classroom.md)
- 系统按账号和课程保存问答、作答与学习记录。单选由程序核对，开放回答依据题意判断是否充分；生成首答提示时只使用公开题设、该次回答和经过题面核验的短引文。重复提交复用已保存结果，重试须指回同一题的尝试。点击朗读使用已存口播和账户音色。完成学习按课程幂等写入学习观察，仍需复测确认掌握情况。

### 9.6 重新回答与对比

- 重新回答创建 `interviews(source='retake')`，保存原报告、问答和当时的简历/JD 版本。复测只呈现这一题，确认文字或录音转写后追加新问答，走同一复盘流程。原追问的上文单独提供给面试者与复盘模型，引用回答证据时只能使用本次转写中的发言。
- 对比页并排展示原问答与 retake 的回答、findings 和评价要点；题目或评价规则版本不同时显著标注，不把不同条件下的差异解释为提升。
- 复测复盘发布时，复测题上某技能有保留的正向反馈且没有保留的问题反馈，原题及其此前各次复测上该技能的待办学习任务改为“复测已补上”（O1-17）。复测追问不会关闭主问题上的缺口；复盘没有评价到的技能不算补上。

## 10 后台任务（`src/server/jobs/`）

- 业务服务用 `enqueueJob(ctx, { type, idempotencyKey, payload })` 入队并取得任务 ID。同一用户、类型和业务键的并发请求共用第一份任务及输入。`getJobStatus(ctx, id)` 按用户查状态、步骤、尝试次数和错误码，查其他账户的任务返回 `null`。
- `pnpm worker` 启动独立进程。在 `scripts/worker.ts` 用 `registerJobHandlers` 登记类型和处理函数，再把每个类型分到一条任务车道（lane）。面试每一步 `interview.step` 有人在页面上等待，归入交互车道；短课生成、复盘、转写、准备路线等常规任务归入后台车道。交互和后台各有 2 个槽位，预备题 `interview.preview` 单独使用 2 个槽位。每个槽位独立认领本车道的类型，通常每秒查一次队列。交互和预备题槽位处理任务后的 30 秒内每 200 毫秒查询一次。后台任务不占面试槽位。每个类型必须恰好属于一条车道，配置错误在启动时报错。收到退出信号后各槽位停止领取新任务，等待正在处理的任务结束。
- 调度器在短事务中用 `FOR UPDATE SKIP LOCKED` 选择一个到期或心跳超时的任务，写入进程标识和新的认领令牌后提交事务，再运行处理器。处理器的 `ctx.ownerId` 来自被锁定的任务记录。后续更新同时核对用户、任务、认领令牌、运行状态和心跳有效期。默认每 10 秒发送一次心跳，超过 30 秒可接手。到期和退避使用数据库时钟。[PostgreSQL 行锁](https://www.postgresql.org/docs/17/sql-select.html#SQL-FOR-UPDATE-SHARE)
- 处理器用 `checkpoint({ step, state })` 一起保存下一步和完整恢复数据。可将当前数据库事务作为第二个参数，使业务写入与检查点一起提交。对外部服务的调用需要业务幂等键或已保存的服务商任务 ID，提交与保存之间中断时按第 9.2 节处理。处理器应观察 `signal`，在失去认领权时停止后续工作。
- 返回 `{ status: 'succeeded', step, state }` 表示完成。需要校对时返回 `awaiting_user` 以及恢复步骤和数据。状态服务在这次暂停期间返回 `waitToken`。用户确认后将该令牌交给 `resumeJob`，过期或重复的确认无法继续另一次暂停。`cancelJob` 可以取消自己排队中、运行中或等待确认的任务。
- 可重试的 `JobFailure` 按 1 秒、2 秒、4 秒递增退避，最多 60 秒。单阶段默认可认领 3 次。不可重试错误以及用完次数的任务转为 `failed`。最后一次运行的进程退出且心跳过期时，下次调度也会将任务标为失败。普通异常只记录 `execution_error`。

## 11 文件存储（`src/server/storage/`）

- `FileStorage` 提供 `put`、`get`（可指定起止字节）、`stat` 和 `delete`。本地磁盘实现在 `STORAGE_DIR` 下保存私有文件，部署时挂载持久卷。测试也可注入内存实现。
- 已登录用户向 `POST /api/projects/[projectId]/media` 发送原始音频字节，使用音频 MIME 作为 `Content-Type`。用户确认有权上传后，客户端发送 `X-Recording-Consent: true`。服务端从会话取得用户并校验项目归属，以服务端时间记录授权。成功响应为 201，`Location` 指向鉴权下载地址。
- 上传时按实际收到的字节执行 `MEDIA_MAX_UPLOAD_BYTES`（默认 128 MiB）并计算 SHA-256。对 MP3、M4A、WAV、Ogg、WebM 和 FLAC 检查声明类型与文件头。时长由后续音频处理确定。完整写入后发布到 `<ownerId>/<projectId>/<assetId>.<ext>`，再写入媒体记录。上传失败会清理临时文件，数据库明确拒绝记录时也会删除对应文件。
- `GET /api/media/[assetId]` 先核验归属，再处理范围。完整读取返回 200，单段字节范围（包括后缀）返回 206 和 `Content-Range`，越界返回 416。多段范围返回完整文件。其他账户读取同一地址得到 404。
- `HEAD` 可读取 MIME、`Accept-Ranges` 和 SHA-256 对应的 ETag，用于后续 `If-Range`。当前 Next.js 的 Node.js 适配层会过滤显式设置的 `Content-Length`。客户端可从上传响应的 `sizeBytes` 取得总大小，或请求 `Range: bytes=0-0`，从 206 的 `Content-Range` 读取总字节数。

## 12 页面与路由（建议）

| 页面 | 路由 |
| --- | --- |
| 项目列表 | `/projects` |
| 学习空间入口、面试记录入口 | `/learning`、`/interviews` |
| 账户页 | `/account` |
| 面试准备，支持用 `?skill=<skillId>` 选中项目路线内的考点 | `/projects/[projectId]` |
| 模拟面试开场与设置 | `/projects/[projectId]/interviews` |
| 复盘与补强 | `/projects/[projectId]/reviews` |
| 项目练习记录 | `/projects/[projectId]/history` |
| 项目资料 | `/projects/[projectId]/materials` |
| 技能地图（按领域和状态查看岗位技能，可点回当前依据） | `/projects/[projectId]/skills` |
| 从准备清单进入技能学习，保留该版本的建议和引文 | `/projects/[projectId]/skills/[skillId]?checklist=<checklistId>` |
| 学习空间 | `/projects/[projectId]/lessons/[lessonId]` |
| 模拟面试 | `/projects/[projectId]/interviews/[interviewId]` |
| 录音整理 | `/projects/[projectId]/recordings/[interviewId]` |
| 复盘详情 | `/projects/[projectId]/reviews/[reviewId]` |
| 回答对比 | `/projects/[projectId]/compare/[retakeQaItemId]` |

- 表单类修改用 Server Actions；流式对话、文件上传/下载、任务状态轮询用 Route Handlers。两者都只做鉴权、参数校验（zod）和调用 service。
- 界面文案使用简体中文；首版不引入 i18n 框架。
- 视觉风格、设计变量、业务状态样式、组件、布局和文案规范见 [frontend.md](frontend.md)。

## 13 错误处理与日志

- 业务错误使用带 `code` 的错误类（`not_found`、`forbidden`、`validation`、`conflict`、`provider_error`、`rate_limited`），在 route handler / server action 边界统一转换为 HTTP 状态和中文提示。
- 服务端日志通过统一的 logger（结构化 JSON），不要在业务代码中散落 `console.log`；日志中不得输出 API key、完整简历或录音文字等敏感内容。

应用自有的账户和媒体接口在边界将 `AppError` 转成 HTTP 状态、稳定的 `code` 和中文 `error`。未知异常返回通用服务错误。HEAD 保留状态和私有缓存头，响应体为空。账户表单复用同一套中文提示。结构化日志按事件选择字段，记录级别和时间，以及适用的操作名、错误码或已注册任务类型。

## 14 测试策略

| 层次 | 要求 |
| --- | --- |
| `domain/` 纯函数 | 必须有单元测试（状态机、追问上限、行动路由、技能状态推导、指标计算） |
| agents / pipelines | 用 FakeLLM 脚本化响应测试：schema 校验、程序覆盖模型建议、引用校验、失败路径 |
| repositories / services | 数据库集成测试（基建由 M0-02 建立），必须覆盖 ownerId 隔离 |
| jobs | 并发认领、心跳超时恢复、幂等键、步骤恢复 |
| 页面 | 关键流程的 Playwright 端到端测试（M2 起逐步添加） |

- 测试不得访问真实模型、语音服务或外网。真实服务的冒烟脚本放在 `scripts/smoke/`，手动运行。
- 测试文件与源文件同目录，命名为 `*.test.ts`。

## 准备内容逐块发布（O6）

`project.intake` 在新任务上先用 `planner.outline` 生成目录和可选首题，再完成公共资料匹配。目录与第一个 `planner.section` 任务一同提交。每个任务在短事务内认领一块，释放锁后调用 `planner.expand_section`，再开事务核对当前版本、追加并安排下一块。全部就绪后用同一队列调用 `planner.audit_sections` 做一次跨板块核对。失败可按块恢复。生成任务使用后台通道，不占面试专用槽位。详见 [ADR-0034](decisions/0034-progressive-preparation.md)。

## 按轮次组织模拟面试（O7）

服务层核实开场参数、项目和可练板块，按当前路线生成有边界的主问题计划。程序根据岗位职责、既往独立作答和本轮目标排题。新场次使用独立的 session 提示词。生成主问题时可使用简历、JD、已发布练习和近期问题。决定追问时只传本组可见对话与轮次，不带内部练习、评价点、私人资料和其他题组。限时与追问上限由状态机控制，达到限制后直接推进。

HR 问答和相应复测以面试沟通为范围，不调取专业资料，也不发布技能观察或专业补强待办。复测处理在发布复盘的事务内核对原题链、评价点和回答引文。详见 [ADR-0035](decisions/0035-interview-sessions.md)。

## 模拟面试的对话与等待（O8）

服务层发布题目后，符合条件的场次可提交一份预备题任务。工作进程把草稿留在任务内，只有正式面试步骤能在听完回答并核对状态后发布它。互动步骤记录判断耗时，并给必要的出题步骤留出剩余预算。客户端首次显示问题时发送幂等回执。服务层按账户和题次加锁确认。

现场材料仅供理解问题，不能用作候选人原话。追问和复测复用原题材料与评价范围。归档后可单独保存一次反问，反问不修改原始转写或复盘。详见 [ADR-0036](decisions/0036-conversational-interviews.md)。

## 出题恢复和逐题核验（O9）

出题模型只用同场公开上下文承接对话。旧题记录用于去重和复练，资料与题面仍分别核验。结构化结果无效时，正式长短轮次可采用经过同一校验的本地替代题或跳过无效追问，保留已保存的回答。预备任务维持草稿身份，只有正式步骤可以决定是否采用。

O9 最初使用两路并发，O13 调整为按题量和重试次数调度。每道题核验完成即单独保存并领取下一题。等待页面只读取已持久化且核验通过的条目，正式报告和衍生状态仍原子发布。旧版失败任务可根据原归档发起使用当前版本的新任务。详见 [ADR-0037](decisions/0037-interview-quality-and-recovery.md)。

## 按岗位补题和材料核对（O10）

[岗位提问角度](interview-library.md)只提供启发，岗位职责决定练习边界。准备页和面试结束流程可以请求补题，worker 通过 `planner.grow_practice` 生成候选，另用 `planner.check_practice` 检查旧答案能否复用。任务只向所属项目的当前路线追加通过核对的练习。生成在事务外，发布前再次核对租约、资料版本和补题批次。

材料核对与回答判断分开。面试官仅依据本题可见内容和候选人原话提出追问。产品复盘对照材料原文核验评价，正式评测默认沿用原调用方式。见 [ADR-0038](decisions/0038-growing-interview-practice.md)。

## 互联网岗位范围（O11）

建项和更新岗位资料共用范围判断。岗位信息不明确时，规划器通过 `planner.role_scope` 核对职责原文。新建面试、补题和个人资料选题在服务端复查当前项目范围，历史读取不要求重新生成路线。参考 [ADR-0039](decisions/0039-internet-careers.md)。

### 岗位考点和面经原题

见 [ADR-0040](decisions/0040-interview-depth.md)。公共考点随应用打包，加载时校验。准备和补题按岗位、职责匹配，排题读取实际可用题目，面试程序决定题型、时间和引用范围。公共专业资料可用于短课、对应问答的复盘和复测。候选清单、证据与审核记录留在维护者工作区。

个人面经沿用私有资料整理，开场时在事务内校验项目、所属账户、资料状态及原文位置。主问题走 `present_material` 事件，后续在普通访谈状态机内处理。公开库的维护工具没有读取个人资料或正式评测的入口。

## O13 可提前交付的结果

独立主问题可在作答期间生成，需承接回答的问答仍等待真实输入。准备路线允许在大纲前做可选的 JD 自查，每次任务并行处理至多两块，逐块提交。课程等待页可以显示已发布练习或已有依据，首节预览要求整稿审核通过。局部修订后复审整份讲义。复盘优先处理开头问答，额外容量用于长回答。预览按已核验的建议排序，完整报告保持原题序。边界、退避和取舍见 [ADR-0041](decisions/0041-progressive-generation.md)。

## O14 追问与独立核验

按 [ADR-0042](decisions/0042-interview-depth-and-verification.md) 执行。面试程序选择候补与时间预算，模型决定当前回答是否有必要延伸。准备服务按职责补缺并独立选择岗位基础，公共维护工具从不读取个人记录。备题在后台核验，前台仅等待已开工且仍可用的任务。产品复盘单独修复无法逐字定位的现场引文。首节独立核验与续课并行，后续全课审核保留。

## O15 生成时限与测评

短课 worker 在已有租约和取消信号之外增加独立时限，草稿和审核共用串行检查点。详见 [ADR-0043](decisions/0043-ai-reliability.md)。离线统计入口为 `pnpm ai:health`，只接收本地显式传入的记录，按 [AI 工程测评](ai-health.md) 分开解释调用和业务成功。

## O16 课程审核与复盘进度

短课用同一份带行号的讲解核对原句。局部修订由程序定位和合并，候选稿再次完整审核。独立组件生产和正文首审可并发，必需组件最终核验失败会阻止发布。复盘流水线按题恢复已验证步骤，服务层持有租约并串行写入进度。详见 [ADR-0044](decisions/0044-lesson-audits-and-review-recovery.md)。

## O17 逐项审核与工作量调度

按 [ADR-0045](decisions/0045-lesson-checks-and-review-scope.md) 执行。备课的条件和反例、同题的评分候选都是待核对信息。模型只引用程序列出的目标。短课修改后完整复核。复盘保留题内依赖和跨题并发，默认沿用原长度顺序。实验性历史排序只从本人近期同类任务读取时间统计，未完成或续跑的样本不用于预测。

## O18 逐项审查与提前交付

[ADR-0046](decisions/0046-lesson-delivery-and-review.md) 说明公共课、个人备课和文字复盘的隔离与失效原则。备课示例的数值从结构化操作数计算，编写、整审和修订使用同一份依据。整稿通过前只显示已有资料、已发布自查题或独立审核过的首段。复杂题将引导交谈的重点与明确要求分开，先限定范围，再合并独立发现交给同一个核验流程。面试中的临时结果不能驱动追问、复测、知识状态或报告预览。

## O19 先核实例子，再核验讲出来的内容

[ADR-0047](decisions/0047-lesson-evidence-and-verification.md) 定义短课试验。备课、写作、改稿与整审共用有版本的公共依据和可复算结果。开启 `LESSON_CLAIM_CHECK` 时，模型只能在冻结候选中选段，程序按原编号取回。整审和事实核验并行，后者先只读口播，再结合正文、图、示例、题目与来源质疑结论。两路结果分别落检查点，合并前不预览新稿。现有互动组件、题目独立求解、用户权限、租约与发布事务不变。普通调用和重试都要绑定任务预期的真实或离线模型来源。

### O20 原题自测、审核和续跑

课堂可为同一份已发布课稿单独出题。原题自查只读已绑定题面和评价点，不用模型。复测沿用原面试入口。变式题需要学习者主动发起，版本和权限由服务端验证，讲解不会因其失败被改写。临时的追加审核与整稿审核并行，未完成时均不能取代正式发布。依据和反例随同一稿件流转，复用由任务、版本和材料范围限制。详见 [ADR-0048](decisions/0048-lesson-practice-and-audit.md)。
