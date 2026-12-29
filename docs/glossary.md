# 术语表与命名约定

代码、数据库、API 和界面必须使用本表的命名，避免同一概念在不同模块中出现多个名字。**新增概念或枚举值时，先在本表登记再写代码**（同一个 PR 内完成即可）。

命名规则：TS 标识符 camelCase / PascalCase；数据库列 snake_case（Drizzle `casing: 'snake_case'` 自动转换）；表名为复数 snake_case；枚举值为小写 snake_case 字符串；内容 ID（技能、评价要点、卡片）用点分 slug。

## 1 核心业务对象

| 中文 | 英文（代码） | 表 / 类型 | 说明 |
| --- | --- | --- | --- |
| 用户 / 所属用户 | user / `ownerId` | `users` | 所有用户数据按 `ownerId` 隔离 |
| 登录会话 | session | `sessions` | 认证库验证会话后提供所属用户的身份 |
| 登录凭据 | credential account | `accounts` | 用户的认证方式及密码哈希 |
| 服务上下文 | service context | `ServiceContext` | 服务端传给用例的 `ownerId` 与数据库连接 |
| 准备项目 | project | `projects` | 用户为一个目标岗位建立的准备空间 |
| 岗位方向 | role | `RoleId` | 首版：`backend`、`ai_app` |
| 岗位配置 | role config | `RoleConfig` | `content/roles/<roleId>/` 三份文件组成的配置，`version` 对应业务记录的 `roleConfigVersion` |
| 技能 / 知识点 | skill | `skillId` | 例：`backend.cache.invalidation` |
| 技能目录 | skill catalog | `RoleConfig.skills` | 岗位配置中的技能树 |
| 问题模板 | question template | `questionTemplateId` | 主问题的可选参考，整个模板集的版本为 `RoleConfig.questionsVersion` |
| 内容来源 | content source | `RoleConfig.sources[].kind` | 岗位内的来源目录。选题可引用公司公开作业 `company_assignment`、候选人自述 `candidate_report`、社区整理 `community_guide`、公开岗位说明 `job_description`。评价要点引用技术资料 `technical_reference` |
| 追问规则 | follow-up policy | `FollowUpPolicy` | 默认每个主问题最多 2 次追问 |
| 评价要点 | criterion | `criterionId` | 一条可判断的考察点，例：`backend.cache.invalidation.consistency` |
| 评价规则 | rubric | `rubricVersion` | 一组评价要点及其版本 |
| 课程要求 | lesson requirements | `RoleConfig.lessonRequirements` | 生成短课时的约束 |
| 知识卡片 | knowledge card | `cardId` | `content/knowledge-cards/`，保存来源链接与版本 |
| 卡片段落 | passage | `passageId` | `<cardId>#p<n>`，引用的最小单位 |
| 检索快照 | retrieval snapshot | `RetrievalSnapshot` | 保存岗位、查询、过滤条件、算法版本，以及段落原文、分数、卡片版本和资料来源。路线短课的跨库快照另存实际检索的岗位库和教师选用的段落顺序 |
| 简历 | resume | `project_documents.kind = 'resume'` | 版本化，不可原地修改 |
| 岗位描述 | job description (JD) | `project_documents.kind = 'job_description'` | 版本化 |
| 资料版本 | project document version | `project_documents.version_no` | 每个项目的简历、岗位描述独立编号。一次保存对应一份不可变正文。 |
| 资料原文件 | document source asset | `source_asset_id` | 上传时保存的 PDF 或 DOCX，归属同一个用户和项目。 |
| 准备清单 | prep checklist | `prep_checklists` | 基于指定版本的简历与岗位描述生成的技能、优先级、练习建议和引文 |
| 准备优先级 | preparation priority | `high`、`medium`、`low` | 在本次清单中的练习顺序，界面显示为“优先准备”“随后准备”“有余力时准备” |
| 技能观察 | skill observation | `skill_observations` | 资料、面试回答或学习记录提供的技能依据。资料观察分别记录简历自述与岗位要求 |
| 技能状态 | skill status | `SkillStatus` | 由观察记录推导，见第 3 节 |
| 技能地图 | skill map | — | 技能状态的可视化页面 |

## 2 面试、录音与问答

| 中文 | 英文（代码） | 表 / 类型 | 说明 |
| --- | --- | --- | --- |
| 面试场次 | interview | `interviews` | `source`：`mock`、`upload`、`retake` |
| 模拟面试 | mock interview | `source = 'mock'` | 系统出题的面试 |
| 外部录音 | uploaded recording | `source = 'upload'` | 用户上传的真实/其他面试录音 |
| 重新回答 / 复测 | retake | `source = 'retake'` | 针对某个问答的再次回答，复用复盘流程 |
| 媒体文件 | media asset | `media_assets` | 录音、回答音频、TTS 音频 |
| 存储键 | storage key | `storageKey` | 服务端生成的私有文件标识，由用户、项目、媒体 UUID 和规范扩展名组成 |
| 录音授权确认 | recording consent | `consentConfirmedAt` | 用户确认有权上传录音后，由服务端记录确认时间 |
| 转写 | transcript | `transcripts` | 每个录音最多一条，保存服务商原始结果 |
| 转写版本 | transcript revision | `transcript_revisions` | 不可变；`kind`：`raw`、`corrected`、`mock`、`retake` |
| 发言 | utterance | `utterances` | 属于某个转写版本；含说话人、文字、时间范围 |
| 说话人标签 | speaker label | `speakerLabel` | 服务返回的编号（如 `spk_0`），**不是**已确认身份 |
| 发言角色 | speaker role | `SpeakerRole` | `candidate`、`interviewer`、`unknown`，需用户确认 |
| 时间精度 | timing precision | `TimingPrecision` | `segment`（逐段）、`chunk`（音频块边界）、`none` |
| 问答 | QA item | `qa_items` | 一个问题及其回答；追问通过 `parentQaItemId` 关联主问题 |
| 主问题 | main question | `parentQaItemId = null` | |
| 追问 | follow-up | `followUpIndex` 1..N | |
| 跳过 | skip | `turns[].skipped` | 完整模拟中的主动跳题，保留题面并记为未作答 |
| 面试状态 | interview status | `InterviewStatus` | 未开始 `not_started`、出题中 `asking`、等待回答 `awaiting_answer`、判断中 `deciding`、正常结束 `completed`、用户放弃 `abandoned` |
| 朗读偏好 | narration settings | `NarrationSettings` | `voice` 是百炼音色 ID，`speed` 取 slow、standard 或 fast，`autoRead` 控制新题自动播放 |
| 面试设置 | interview settings | `InterviewSettings` | `mainQuestionCount` 为每场主问题总数，`maxFollowUps` 为每道主问题的追问上限 |
| 考察方向 | interview topic | `InterviewTopic` | 计划中的一个主问题方向。`mainIndex` 从 0 开始；问答序号 `seq` 从 1 开始，追问的 `parentSeq` 指向所属主问题 |
| 对话状态 | interview state | `InterviewState` | 程序控制的状态机，见 architecture.md |
| 服务商任务 ID | provider task ID | `providerTaskId` | 异步转写任务的外部 ID，提交后立即持久化 |

## 3 复盘、反馈与学习

| 中文 | 英文（代码） | 表 / 类型 | 说明 |
| --- | --- | --- | --- |
| 复盘报告 | review | `reviews` | 针对某个转写版本生成；记录模型、提示词、规则版本 |
| 报告状态 | review status | `reviews.status` | `generating` 为正在处理或等待恢复，`completed` 为已发布 |
| 逐题复盘状态 | review result status | `runReview().status` | `reviewed` 为完成生成和核验，`no_candidate_answer` 为本题没有已确认的候选人回答 |
| 反馈条目 / 发现 | finding | `findings` | 一条具体判断，`stage`：`draft`、`verified` |
| 具体判断 | claim | `finding.claim` | 指出哪个要点有错误、遗漏或表达不清 |
| 回答证据 | evidence | `EvidenceSpan` | `utteranceId` + 字符区间 + 原话；可推导音频范围 |
| 判断依据 | grounds | `finding.criterionId` + `references` | 评价要点 + 卡片段落 |
| 核验 | verification | `VerificationVerdict` | `keep`、`revise`、`withdraw`、`insufficient_evidence` |
| 用例推演 | demonstration | `finding.demonstration` | 特定题设下可以逐步核对的反例或计算。核验员独立复算，报告在评价依据中展示。 |
| 问题类型 | issue type | `IssueType` | `knowledge_gap`、`unclear_expression`、`missing_project_detail`、`insufficient_context` |
| 后续行动 | next action | `NextActionType` | `learn`、`re_answer`、`supply_facts`、`clarify` |
| 反馈分组 | feedback group | `feedbackGroup` | 复盘页按核验结果统计反馈：`demonstrated`（已展现，保留且无问题类型）、`practice`（待练习）、`clarify`（待澄清，信息不足或上下文不足）、`withdrawn`（已撤回，不计数） |
| 本场后续行动 | review actions | `ReviewActionItem` | 一份复盘里还要做的行动。同一技能的学习建议合并为一项（`learn:<技能>`），其余一条反馈一项；按学习规划的顺序列出并附理由（`action_plans`），复测补上的不再列出（O1-17） |
| 学习任务 | learning task | `learning_tasks` | `origin`：`checklist`、`finding`。复盘生成的任务初始状态为 `pending`（待处理） |
| 课堂练习偏好 | classroom practice preference | `lessonPracticeEnabled` | 账户级开关，默认关闭。关闭时直接阅读，可以不作答完成课程。 |
| 课程图示 | lesson diagram | `LessonDiagram` | 课程存档中的可渲染图示，包括流程图、时序图、数值图、版式对照和互动课件。旧课的 Mermaid 源码在读取时转换成流程图或时序图。 |
| 流程图 | flow diagram | `flow` | 节点和连线组成的关系图，节点可标人、系统、数据、队列、判断、事件或结果（`role`）。 |
| 时序图 | sequence diagram | `sequence` | 参与者之间按顺序收发的消息，图上带消息编号。 |
| 讲解指向 | narration focus | `Lesson.steps[].focus` | 讲解词每句指向图中的一个对象：流程图节点 `id` 或时序图消息序号，不指向写 null。播放到这一句时高亮该对象，图按节点和消息的先后展开到它为止；指向无效的句子不高亮。 |
| 讲解句 | narration sentence | `StageSentence` | 讲解词按句号、问号、叹号、分号或换行断开的一句，课堂逐句朗读和显示字幕，朗读接口用 `sentence` 序号取句。 |
| 互动课件 | interactive lesson visual | `capacity`、`event_order` | 在课堂步骤里调每期容量或交换两个事件，由程序重新计算结果；操作可以跳过。 |
| 互动演示组件 | lesson widget | `Lesson.steps[].widget` | 由单独一次模型调用生成的完整 HTML 页面，在沙箱 iframe 中运行，演示调参数看结果（`simulation`）或逐步演示算法、协议（`walkthrough`）。校验、审课或加载不通过时退回静态图示。 |
| 组件需求 | widget plan | `widgetPlan` | 编课稿在一步上写的组件类型和要演示的内容，只在备课选了 `widget` 时允许，发布时去掉。 |
| 讲解指令 | widget cue | `WidgetCue` | 讲解某一句时课堂对组件做的动作：`reveal`（显示并高亮）、`highlight`、`annotate`、`setState`。 |
| 随堂题 | embedded question | `Lesson.steps[].check` | 穿插在讲解步骤中的单选或简答题，附参考答案和解析。课后练习存入 `Lesson.practice`。 |
| 随堂作答 | step answer | `lesson_step_answers` | 学员在某一课程步骤的最近一次正式提交，用于回看或修改。 |
| 短课来源 | lesson source | `LessonSource` | `skill` 记录面试前选定的岗位技能，`finding` 记录有已核验回答证据的复盘反馈。 |
| 短课 | lesson | `lessons` | 分步图文讲解，可朗读；练习可选，整课可以无题。 |
| 审课备注 | review note | `Lesson.reviewNotes` | 已讲到全部路线要求的短课发布时保留的审课剩余意见，含引用原文、修改意见和所在步骤。 |
| 课程步骤 | lesson step | `LessonStep` | |
| 前一节已发布短课 | preceding published lesson | `previousLesson` | 备课时固定的紧邻前一节版本，可以回看那节课的原文。 |
| 本课的独立判断 | independent judgment | `independentJudgment` | 希望学员能够根据哪些证据做什么决定，课程即使没有题也可以示范这一判断。 |
| 下一步 | next step | `chooseNextStep` | 项目主页抬高区块推荐的一项行动：继续面试、继续短课、查看复盘或开始面试，由程序按已保存的记录决定。 |
| 短课学习进度 | lesson progress | `lesson_progress` | 学员在一节短课当前读到的步骤，可覆盖，换设备也能从这一步继续。显示为“第 n / m 步”，不是学习证据。 |
| 课堂问答 | lesson chat | `lesson_messages` | 同一短课内保存的提问与助教回答，按轮次成对记录 |
| 练习题 | practice item | `Lesson.practice` | |
| 练习作答 | practice attempt | `practice_attempts` | 一次随堂或课后作答及其反馈；重试关联同一题上一次已获提示的尝试。 |
| 事后补充 | fact supplement | `fact_supplements` | `experience` 记录本人补充的项目经历，`clarification` 记录对题意或上下文的说明。 |
| 回答对比 | answer comparison | — | 原问答与 retake 问答并排，标明规则/题目是否一致 |

问题类型与后续行动的默认对应（实现方案第 5 节）：

| `IssueType` | 默认 `NextActionType` | 含义 |
| --- | --- | --- |
| `knowledge_gap` | `learn` | 生成短课和练习，再复测 |
| `unclear_expression` | `re_answer` | 给出组织建议，引导重新回答 |
| `missing_project_detail` | `supply_facts` | 请用户补充真实经历和个人贡献 |
| `insufficient_context` | `clarify` | 音频不清或上下文不足，先校对或补充信息 |

技能状态（实现方案第 6 节；由 `skill_observations` 推导，不直接写入）：

| `SkillStatus` | 中文 | 进入条件 |
| --- | --- | --- |
| `unverified` | 待验证 | 目前只有资料依据，或回答尚缺可核验的技能证据 |
| `demonstrated` | 已展现 | 一次回答给出了明确支持该技能的经核验原话，且尚无已核验的缺口。清单同时展示回答引文 |
| `gap_found` | 发现缺口 | 已核验的 finding 指出该技能的问题 |
| `studied` | 补强待复测 | 发现缺口后完成了相关学习（**不代表已掌握**） |
| `reassessed` | 已复测 | 学习后有新的回答证据并完成复盘 |

首次回答符合「已展现」的条件时即可进入该状态。详见 [ADR-0008](decisions/0008-demonstrated-skill-status.md)。

## 4 Agent 与系统组件

| 中文 | 英文（代码） | 目录 | 职责 |
| --- | --- | --- | --- |
| 学习规划 Agent | planner | `src/server/agents/planner/` | 提取岗位要求、准备清单、选技能和后续活动 |
| 面试官 Agent | interviewer | `src/server/agents/interviewer/` | 提主问题、理解回答、追问 |
| 复盘 Agent | reviewer | `src/server/agents/reviewer/` | 检索、生成结构化反馈、核验 |
| 教学 Agent | tutor | `src/server/agents/tutor/` | 生成短课、回答课堂问题、组织练习 |
| 后台任务 | job | `jobs` | 认领、心跳、重试、恢复 |
| 业务错误码 | application error code | `AppErrorCode` | 用于在接口和表单边界匹配 HTTP 状态与中文提示，未知异常统一为 `internal_error` |
| 幂等键 | idempotency key | `idempotencyKey` | 业务服务提供稳定标识。任务入队时按会话用户和任务类型隔离，重复请求共用任务。 |
| 认领令牌 | claim token | `claimToken` | 每次认领生成的 UUID，用于拒绝过期进程写回。任务等待用户时作为这次确认的 `waitToken`。 |
| 步骤检查点 | checkpoint | `step`、`state` | 一起持久化的下一步及其恢复数据，例如已经提交的转写任务 ID。 |
| 任务车道 | worker lane | `WorkerLane` | worker 内独立认领的一组任务类型及其并发槽位。`interactive` 只处理 `interview.step`，`background` 处理其余类型，长任务不会推迟交互车道。 |
| 模型调用记录 | LLM call log | `llm_calls` | token、成本、耗时、模型、提示词版本 |
| 个人 DeepSeek Key | personal DeepSeek API key | `deepseek_keys` | 登录用户为自己账号的在线模型调用提供的凭据。保存前的验证记为 `account.verify_key`。 |
| 调用尝试 | call attempt | `invocationId`、`attempt` | 同一生成请求共用一个 UUID，尝试序号从 1 起计 |
| 提示词引用 | prompt ref | `PromptRef` | `<promptId>@<version>#<hash8>` |

## 5 其他枚举取值

| 类型 | 取值 | 用在 |
| --- | --- | --- |
| 模型调用状态 | `succeeded`、`failed`、`cancelled` | `llm_calls.status` |
| 计费时段 | `peak`、`off_peak` | `llm_calls.pricing_period` |
| 模型调用用途 | `planner.prepare`、`interview.question`、`interview.follow_up`、`review.generate`、`review.verify`、`review.direct_baseline`、`lesson.generate`、`lesson.widget`、`tutor.chat`、`smoke.json` | `llm_calls.purpose` 与生成参数配置 |
| `SkillObservationKind` | `resume_claim`、`jd_requirement`、`answer_evidence`（经核验的正向回答证据）、`finding`、`lesson_completed`、`retake_reviewed` | `skill_observations.kind` |
| `MediaAssetKind` | `recording`（外部录音）、`answer_clip`（模拟面试回答音频）、`tts`（合成语音）、`document`（资料原文件） | `media_assets.kind` |
| 回答录音状态 | `submitting`（正在提交）、`processing`（已取得任务 ID）、`ready`（已完成转写）、`failed`（转写失败） | `answer_clips.status` |
| 外部录音转写任务 | `recording.transcribe` 保存原始发言后进入 `awaiting_user`，等待校对，首次确认后进入 `succeeded`。没有发言时直接以 `raw_empty` 结束 | `jobs.type` |
| 面试后台任务 | `interview.step` 负责一轮出题或判断；`review.generate` 接收已结束且有回答的转写版本 | `jobs.type` |
| `JobStatus` | `queued`、`running`、`awaiting_user`、`succeeded`、`failed`、`cancelled` | `jobs.status` |
| `FindingStage` | `draft`、`verified` | `findings.stage` |
| `UserRole` | `member`、`admin` | `users.role` |

面试、复盘、课程等记录的 `status` 取值在对应任务实现时补充到本表。

## 6 评测

| 中文 | 英文（代码） | 位置 | 说明 |
| --- | --- | --- | --- |
| 评测案例 | eval case | `eval/data/cases/` | 虚构简历、JD、问题和人工编写的回答 |
| 开发集 / 测试集 | dev / test split | `split` | 按问题家族和项目场景划分 |
| 问题家族 | question family | `questionFamily` | 相关改写必须在同一集合 |
| 项目场景 | project scenario | `projectScenario` | 两个案例使用相同场景时，与其相连的问题家族一同划分 |
| 回答类别 | answer category | `answerCategory` | 可选的人工分类：`correct`、`partially_correct`、`factual_error`、`insufficient_context`，与模型输入分开存放 |
| 标准标注 | gold annotation | `eval/data/annotations/` | 预期要点、回答证据、能否判断 |
| 应检问题 | expected problem | `isProblem` | 人工标准中应由反馈指出的问题，遗漏时计入 FN。能否判断能力或经历另由 `judgeable` 表达 |
| 盲评评分表 | blind rating sheet | `ballotSchema` | 用匿名编号记录逐条人工匹配、建议质量和无依据负面判断 |
| 独立标注模板 | annotation worksheet | `sheetSchema` | 每位标注者各自领取一份；`points: null` 表示尚未填写，空数组表示已确认无要点 |
| 标注一致性 | inter-annotator agreement | `agreement` / `kappa` | 比较同一要点的“能否判断”，同时列出单方要点、待对齐要点及证据分歧 |
| 隐藏事实单 | hidden fact sheet | `eval/data/hidden-facts/` | 追问评测中候选人的真实经历 |
| 实验条件 | condition | `EvalCondition` | `direct_llm`、`review_pipeline`；追问评测 `direct_interviewer`、`interview_pipeline` |
| 冻结配置 | frozen config | `eval/frozen/` | 正式实验前固定的模型、参数、提示词、资料哈希 |
| 评测运行 | eval run | `eval/runs/` | manifest + 输出 + 调用记录 |

**准备路线（intake plan）**：按项目目标生成的分阶段技能、练习任务与评价要点。每个新项目拥有自己的规划快照。

**准备路线版本（project route version）** 记录某次规划的考点、任务与评价依据。首次规划沿用项目 ID 生成版本号。更新后的版本号由服务端按重排任务 ID 生成。

**个人面试资料（personal material）** 来自「补充我的题库」。整理条目的 `kind` 分为 `question`（面试原题）、`concept`（资料知识点）和 `recollection`（作者回答或回忆）。`material.organize` 为后台任务，`planner.organize_material` 和 `planner.match_material` 分别用于整理和选材。

## 练习入口与进度（O2）

| 名称 | 中文 | 含义 |
| --- | --- | --- |
| `QuickPractice` | 只练一题 | 属于 `mock`，单场 1 道主问题、无追问，可指定考点。与回到原题的 `retake` 分开 |
| `guidedPractice` | 单题练习 | 新单题场次的可选标记，启用两级提示 |
| `hintLevel` | 已查看提示级别 | 当前轮次已公开的最高级别，1 为「给点提示」，2 为「看答题思路」。提交后问答记录显示「看过提示」 |
| `TodayPlan` | 今天的练习建议 | 依据本次选择的可用时间和已有记录提供入口，不写账户设置 |
| `sessionProgress` | 场次处理进度 | 由面试、转写与复盘任务推导的展示状态，非持久化状态机 |
| `practice` | 主问题出题上下文 | 当次计划的可选信息，包含提问角度、近期问题、可选的路线练习要求和私人考点标识 |
| `duty` | 岗位职责 | 路线练习对应的独立工作结果，同一职责的多个练习共用一个名称 |
| `quantityCheck` | 数量核对 | 核验模型标出的题干数字、运算和回答结果，或无法直接复算的原因 |

## 分板块准备（O6）

- 准备板块（preparation section）对应一组有关联的工作职责和可独立练习的任务。`core` 优先于 `extra`，用户点选可调整待处理顺序。
- 生成状态（section status）包括待准备 `pending`、准备中 `running`、已备齐 `ready` 和失败 `failed`。已发布的题随时可练，技能状态仍按学习和作答证据计算。
- 查漏（section audit）用原始资料核对全部已发布题目，允许追加练习或列出待确认项，不评价候选人的作答。

## 面试轮次（O7）

- `SessionOptions.round` 指本场类型。combined 为综合面，hr 为 HR 初面，manager 为业务主管面，professional 为专业面。
- `angle` 是本题意图，例如本人贡献、决策依据或协作经历。题目用语由面试官结合本场对话决定。
- `contextSkillId` 是仅用于组织话题和识别历史的关联，不是专业能力的评价依据。
- `time_budget` 表示作答时间不足，程序取消追问或保存当前回答后结束。
- 核心职责进度按本轮目录中不同的核心岗位要求统计。missing、unpracticed、needs_evidence、confirmed 分别指缺题、未练、答过待补和已有核验依据。

## 模拟面试体验（O8）

- 预备题（`interview.preview`）是候选人作答期间准备的一道独立主问题。确认换题后才可采用。
- 承接原话（`continuationQuote`）是换题时从最新回答逐字摘录、值得下一题接着聊的内容。
- 现场材料（`material`）是面试官与候选人共同看到的短记录，和准备资料、回答原话分开。
- 复盘范围（`reviewScope`）表示本题实际选定的评价点。候选人反问（`closing`）是完整模拟结束时可跳过的一次交流。

## 复练和核验预览（O9）

- 本场目标（`session.intent`）选择拓展新场景或复练薄弱点。
- 替代题（`recovery`）是模型题无法使用时，根据当前公开考点生成并经过校验的问句。
- 复盘预览展示已核验并保存的单题反馈和整场复盘进度。

## 持续补题与追问依据（O10）

- 提问角度（`InterviewLibraryAngle`）是按工作职责选择的出题思路，带有稳定标识和版本。
- 补题（`practice growth`）在已完成的准备板块里追加通过核对的新考点，不更换原有考点。
- 追问依据（`probeReason`）标明漏答（`missing_answer`）、缺少依据的断言（`unsupported_claim`）或两个动作之间的中断风险（`failure_between_steps`）。
- 材料核对（`materialBoundary`）先只看问题和现场材料，区分记录直接支持的事实与尚不能确认的信息。

## 互联网岗位（O11）

- 互联网岗位指直接建设或经营软件、数字产品及在线服务的岗位，按当前目标和工作职责识别。
- 最近补题指当前路线最后一个完成批次实际发布的题目，按 `expansion.batch` 归集。之前的题仍可在原板块找到。

### 公共考点和面经模拟

- 练习形式 `ExerciseFormat` 包括专业基础 `foundation`、项目经历 `experience`、案例推演 `scenario`、现场练习 `task`。形式决定怎么问，技能 ID 标识练什么。
- 公共考点 `PublicCard` 是带岗位、专业依据、适用条件、问题变体和追问分支的版本化内容。题面变体共用一个考点 ID。
- 递进追问 `extension` 以候选人本次回答里的具体做法或概念为起点。它不直接表示对方答错。
- 面经模拟 `materialInterview` 以本人核对过的原题列表开启的专业面。用户可直接对其中一道题做原题复测。

### O13 等待期间的内容

- 课前自查和准备自查（warmup）来自已经存在的练习或公共考点，未计分，不改变面试与学习状态。
- 短课参考要点（brief）是一段已关联来源的知识摘录。首节预览（preview）来自核验通过的课程草稿，仍需等后续检查发布完整短课。
- 局部修订（lesson.patch）只替换能够唯一定位的一至两处正文或口播，之后仍复审全课。
- 换题等待超时恢复（wait_timeout）表示使用通过检查的同一考点题面继续面试。

### O14 面试深度和题库增长

- 候补主问（reserve topic）只在基本计划之后且时间足够时启用。追问仍围绕当前回答，不计为新主问。
- 岗位基础（role foundation）在公开题库内按岗位和职责补充，与求职者的经历分开。
- 线索（lead）记录面经涉及的抽象考点。ready_to_draft 说明来源数量达到了起草门槛，不代表批准发布。
- 材料未核实（materialUnverified）表示现场证据没有通过核对，不计入需要求职者补充的反馈。
- 分段短课（staged）允许首步通过独立审核后预览，完整内容以整课发布为准。

### O15 短课和复盘

- `lesson_timeout` 表示一次短课执行到达时限，用户可手动继续。
- `unsupported_derivation` 表示归给作答者的显式算式中有数值无法从该题回答定位，保留核查记录，不作为学习缺口。

### O16 审核与恢复

- `critical` 表示事实、条件或行动风险，`clarity` 表示理解障碍。这两类和未分类意见都会阻止有问题的讲解发布。`polish` 只用于可选的措辞建议。
- `requiresWidget` 表示本次学习要求必须完成互动演示。静态内容不能替代这一要求。
- `reviewProgress` 保存复盘中单题已验证格式的中间结果。初评仅供独立核验，不对用户展示。

### O17 教学复核与开放问题

- boundaries 表示每个必讲点的依据、条件、反例和补救假设。
- related 为同一修改意见的关联位置。rechecks 表示上一轮意见已解决（resolved）、争议内容已删除（removed）、仍存在（open）或尚不确定（uncertain）。moreIssues 为尚未列完意见的标记。
- openQuestion 指不计入岗位能力的开放交流。match_question 指从原题的候选评价点重新核实适用范围。
- selectedTarget 为旧题重新匹配时唯一选中的评价点及相应提问原文。不能匹配时为 null。
- reviewTiming 是按问答保存的执行耗时，时长单位为毫秒。

### O18 交付与复盘

- 公共成课（public edition）仅由指定版本公共题卡和公共资料离线生成，审核、批准后可在精确匹配的项目打开。
- 提前备课（lesson.prepare）由本人明确选择下一节，和正式生成共用审核与幂等范围。
- 明确要求（requirement）是可以在本题发问或展示材料中逐字定位的作答要求。同一要求可有多处独立错误。
- 提前核对（review.advance）是在经授权的文字面试中预先处理已经提交的题目。交卷后重新校验才可进入正式报告。

### O19 短课核验

- 依据片段（lesson evidence）指由公开资料整理、限定适用条件和版本的讲解依据。原文位置、教学例子及检查方法各自记录。
- 可复算示例（example probe）将一组有限输入和预期交给固定程序验证，并计算一个对照结果。没有适用规则的题不声称已经复算。
- 口播复述（lesson.listen）只根据口播文本复述条件和结论，不读正文，也不测真实音色或语速。
- 反例核验（lesson.challenge）在原句和资料中核对每步的关键判断，记录可推翻条件、具体问题和原句位置。

### v2 工作室评分与复测演进

- 四维锚定评分（`RubricScore`）将单题复盘拆为 4 个按岗位原型自适应的维度（深度 35%、证据与归因 25%、边界兜底 20%、表达结构 20%），由程序按权重汇总 0–100 分，并与招聘门槛 `BarVerdict`（`<60 no_hire`、`60–74 borderline`、`75–87 hire`、`88+ strong_hire`；存在未消除阻塞缺口时上限 `hire`）强制对齐。
- 进步差值与归因（`ScoreDelta`）在同题复测或同技能再次练习时由服务端确定性计算（`currentTotal - previousTotal` 及各维度差值），盲评阶段不向模型传递历史分数以防锚定偏差，并附带基于前后缺口对照的一句话归因（`attribution`）。
- 复合方向规划（`publicFamilies`）在无 JD 且简历覆盖多个相邻互联网方向（如后端开发 + AI 应用）时，保留各主要互联网方向并默认采用口述面试题型（不强制注入手撕代码/SQL 动手题）。


### O20 原题与变式

- 原题自测（recall）指合上讲解，自己作答后对照原评价点。自查反馈不算技能证据。
- 变式题（variant）改变一个需要重新判断的条件。独立出题调用为 `lesson.extra_practice`。答过原题、选对一项和通过复测分别记录。
- 原审核（classic）保留整稿检查。收紧结构（tightened）按该稿列出必填项。编号审核（grouped）改用原文位置编号，程序还原引文。对照开关 `LESSON_AUDIT_SHADOW` 默认为 `off`。
- 补交范围为整表（whole）、一项（field）或关联分组（group）。这是审核答卷的补交次数，与给课稿改了几遍分别统计。
