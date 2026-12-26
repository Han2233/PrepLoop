# 数据模型

本文列出业务实体、关键字段和**不变量**。字段清单是设计指导，最终以 `src/server/db/schema/` 为准；但第 1 节的通用约定和第 3 节的不变量必须遵守，修改它们需要 ADR。

**同步规则：** 修改 schema 的 PR 必须同时更新本文对应条目，并用 `pnpm db:generate` 生成迁移。

## 1 通用约定

- 主键：`id uuid`，默认 `gen_random_uuid()`。内容类 ID（技能、评价要点、卡片、段落）用文本 slug，不建外键表。
- 岗位配置的 `role.yaml.version` 对应 `role_config_version`，`rubric.yaml.rubricVersion` 对应 `rubric_version`。文件格式和版本更新约定见 [岗位配置说明](../content/README.md)。
- 用户数据表用 `ownerIdColumn()` 定义 `owner_id uuid not null`（引用 `users.id`），并在表上建立以 `owner_id` 开头的索引。
- 时间：`created_at` / `updated_at` 使用 `timestamptz`，默认取数据库当前时间。通过 Drizzle 更新记录时，`updated_at` 自动刷新。音频位置使用整数毫秒 `start_ms` / `end_ms`。
- 枚举：用 `text` + 应用层 zod 校验（或 Postgres enum），取值必须与 [glossary.md](glossary.md) 一致。
- 版本化记录（简历/JD 版本、转写版本、复盘报告、finding）**只追加，不原地修改**。
- 结构化但不需要单独查询的内容（模型原始输出、检索快照、课程 JSON）用 `jsonb`，写入前必须经过 zod 校验。
- 复盘用的单次检索快照由 [retrievalSnapshotSchema](../src/server/retrieval/retrieval-snapshot.ts) 校验。每个命中保留 `cardId`、`cardVersion`、`passageId`、原文、分数和来源，随所用问答一起归档。快照按复盘与问答保存在 `review_items`。
- 路线短课的 `lessons.retrieval` 接受原单岗位快照和 `lesson-bm25-v2`。后者的 `roleId` 是项目岗位，`sourceRoleIds` 记录实际检索的公开资料库，`hits` 是教师可用的段落。候选原文随第 5 版课程任务入队，选材序号和调用记录随检查点保存。课程步骤的引文均在当次保存的段落内定位。
- 迁移：只用 drizzle-kit 生成；已合并到 main 的迁移文件不得修改；删除列或数据的迁移需在 PR 中说明并经组员确认。

## 2 实体

### 2.1 账户与项目

| 表 | 关键字段 | 说明 |
| --- | --- | --- |
| `users` | `id`, `email`, `email_verified`, `display_name`, `image?`, `role`, `created_at`, `updated_at` | 登录邮箱唯一，注册时从邮箱生成显示名，`email_verified` 默认 `false`。`user_role` 取 `member`（默认）或 `admin`。`users.id` 即账户的 `ownerId`。 |
| `deepseek_keys` | `owner_id`（主键）、`encrypted_key`、`suffix` | 每个账户最多一条。密文带格式版本、随机 nonce 和认证标签，并绑定所属账户。页面仅查询末四位。验证成功后原子替换，移除即删除该行，旧账号从未配置状态开始。 |
| `interview_settings` | `owner_id`（主键）、`main_question_count`、`max_follow_ups`、`voice`、`speed`、`auto_read`、`lesson_practice_enabled` | 每个账户一份。朗读默认温柔女声、标准语速、关闭自动播放。保存朗读偏好与题量分别更新对应列。主问题 1–10 道，每题追问 0–5 次。尚未保存设置的账户使用 3 道主问题和最多 2 次追问。开场时场次保存完整计划和上限。课堂练习默认为关闭，缺少设置行的老账号也直接看课。 |
| `accounts` | `id`, `owner_id`, `provider_id`, `account_id`, `password_hash?`, 凭据字段、时间戳 | Better Auth 的认证凭据。`(provider_id, account_id)` 唯一，邮箱密码方式保存密码哈希。 |
| `sessions` | `id`, `owner_id`, `token`, `expires_at`, `ip_address?`, `user_agent?`, 时间戳 | `token` 唯一。认证库验证会话后，服务端使用它所属用户的 UUID。退出时撤销当前会话。 |
| `verifications` | `id`, `identifier`, `value`, `expires_at`, 时间戳 | 认证库内部的临时验证记录，按 `identifier` 检索，可在用户建立前产生。 |
| `projects` | `id`, `owner_id`, `title`, `role_id`, `role_config_version`, `current_resume_id?`, `current_jd_id?`, `archived_at?`, 时间戳 | 岗位配置版本由服务端从岗位目录读取。对话式项目另存 intake_goal、role_label、intake_snapshot。当前快照按版本发布，含本次路线、匹配的岗位配置副本、模型和 PromptRef。新路线的 model、promptRef 归属独立规划，matching 的 model、promptRef 记录后置的岗位与技能匹配。旧快照允许缺少 matching。旧项目这三列为空。两个当前版本指针各自指向本项目的一份资料，早期项目的指针初始为空。 |
| `project_route_versions` | `id`, `owner_id`, `project_id`, `role_config_version`, `intake_snapshot`, `material_topics`, `created_at` | 追加保存被替换的准备路线和当时的手选考点。账户、项目和配置版本联合唯一。与发布新版共用事务。旧面试、复盘和复测依照原配置版本回读，资料版本仍由场次及报告保存。 |
| `project_documents` | `id`, `owner_id`, `project_id`, `kind`（`resume` / `job_description`）, `version_no`, `text`, `source_asset_id?`, `source_name?`, `created_at` | 每个项目的两类资料分别从 1 编号。上传版本同时保存提取的正文、原文件引用和文件名，粘贴版本只保存正文。 |

保存资料时，事务锁定所属项目行，追加新版本、登记上传原件并移动对应的当前指针。唯一约束覆盖所属用户、项目、资料种类和版本号。指针和原文件引用通过复合外键核对所属用户和项目。同一表单重试会复用已保存的版本。项目主页仅查询当前版本摘要，历史正文按所属用户、项目、种类和版本 ID 查询。

### 2.2 准备与技能

| 表 | 关键字段 | 说明 |
| --- | --- | --- |
| `prep_checklists` | `owner_id`, `project_id`, `resume_id`, `jd_id`, `role_config_version`, `prompt_version`, `items jsonb`, `llm_call_id` | 每份清单固定两份资料、岗位配置和提示词版本，关联实际通过校验的调用及其 PromptRef |
| `skill_observations` | `owner_id`, `project_id`, `skill_id`, `kind`, `source_type`, `source_id`, `summary`, `verdict?`, `issue_type?`, `answered_at?`, `answer_evidence jsonb?`, `created_at` | 项目内某个技能的一次观察，状态随观察记录推导 |

每个项目对同一对资料版本、岗位配置版本和提示词版本只生成一份清单。清单 ID 与生成任务 ID 一致。每项保存技能 ID 与标题、优先级、准备理由、资料引文及其在正文中的 UTF-16 左闭右开区间。引文必须与对应版本的连续原文一致。若检索到延伸阅读，另存卡片 ID、版本、段落 ID、标题和来源链接。

清单与资料观察在同一事务内写入。每份资料版本对同一技能、同一种观察只记一次。简历引文写作 `resume_claim`，岗位引文写作 `jd_requirement`，两者的 `source_type` 都是 `project_document`，`source_id` 指向被引用的版本。单凭这些观察，技能状态为“待验证”。

回答引文 `answer_evidence` 保存 `revisionId`、`utteranceId`、`charStart`、`charEnd` 和 `quote`。复盘写入方从同一用户、项目和转写版本取得候选人发言，逐字核对原文和 UTF-16 左闭右开区间。旧资料观察的新增字段可为空。

| 观察 | 来源 | 推导时使用的依据 |
| --- | --- | --- |
| `answer_evidence` | `utterance`，ID 等于引文的发言 ID | 一次明确的正向核验（`keep` 或 `revise`）及其回答原话 |
| `finding` | `finding`，已核验的反馈 ID | `keep` 或 `revise`、具体问题类型及引文。上下文不足的记录仅供澄清 |
| `lesson_completed` | `lesson`，课程 ID | 最近一次已核验缺口之后完成相关学习 |
| `retake_reviewed` | `review`，已完成的复测报告 ID | 新发言的引文与实际作答时间 `answered_at`。作答须晚于该轮学习，且已完成复盘 |

推导按业务事件发生时间 `created_at` 处理，回放事件时沿用原时间。相同时刻的记录不足以证明先后。新的已核验缺口开启新一轮学习。清单和学习页按所属用户、项目和技能读取观察，打开旧清单时仍可看到该项目中技能的当前状态。

### 2.3 面试、录音与问答

| 表 | 关键字段 | 说明 |
| --- | --- | --- |
| `interviews` | `owner_id`, `project_id`, `source`(`mock`/`upload`/`retake`), `status`, `resume_id?`, `jd_id?`, `state jsonb`, `version`, `started_at`, `ended_at?` | 文字面试在 state 中保存岗位、模板和评价规则版本、考察计划及每轮问答。version 用于并发写入检查 |
| `media_assets` | `owner_id`, `project_id`, `interview_id?`, `kind`（`recording` / `answer_clip` / `tts` / `document`）, `storage_key`, `mime_type`, `size_bytes`, `duration_ms?`, `sha256`, `consent_confirmed_at?` | `(owner_id, project_id)` 指向同一用户的项目。`storage_key` 唯一，大小为正，SHA-256 根据文件字节计算。录音记录授权时间，资料原件通过鉴权下载为附件。 |
| `answer_clips` | `id`, `owner_id`, `project_id`, `interview_id`, `seq`, `asset_id`, `provider`, `provider_task_id?`, `status`, `transcript?`, `raw_result?` | 一次录制对应一个请求 ID 和一份私有音频。同一题可重录。确认提交后，面试轮次的 `answerAudioId` 指向选中的媒体，`answer` 保存校对后的文字。原始转写单独保留。 |
| `transcripts` | `owner_id`, `media_asset_id`(**唯一**), `provider`, `provider_task_id?`, `status`, `raw_result jsonb` | 每个录音只转写一次；原始结果永久保留 |
| `transcript_revisions` | `owner_id`, `interview_id`, `transcript_id?`, `revision_no`, `kind`(`raw`/`corrected`/`mock`/`retake`), `based_on_revision_id?`, `edit_hash?`, `confirmed_for_review_at?` | 每次确认校对都追加版本，记录所依据版本及校对内容摘要。重复提交同一份校对返回原先保存的版本。 |
| `utterances` | `revision_id`, `seq`, `speaker_label`, `speaker_role`, `text`, `start_ms?`, `end_ms?`, `timing_precision`, `media_asset_id?` | 属于某个版本；`speaker_role` 需用户确认后才为 `candidate`/`interviewer` |
| `qa_items` | `owner_id`, `interview_id`, `revision_id`, `seq`, `parent_qa_item_id?`, `follow_up_index`, `skill_ids text[]`, `question_template_id?`, `question_utterance_ids uuid[]`, `answer_utterance_ids uuid[]`, `retake_of_qa_item_id?`, `retake_of_review_id?` | 问答边界属于版本，调整边界即产生新版本。复测的两个来源字段成对出现，复合外键固定同一账号下的原报告与问答 |

[ADR-0029](decisions/0029-practice-continuity.md) 沿用 `interviews.source=mock`。只练一题时计划长度为 1、追问上限为 0。新计划的 `state.plan[].practice` 可选，记录提问角度 `approach`、可选的路线练习要求 `routeExercise`、同考点最多 5 道近期主问题 `recentQuestions` 和可选的 `personalSkillId`。私人考点不写入公共评分技能列表。旧场次没有这个字段，续答继续使用原计划。提交并结束在同一次事务内保存当前回答和结束记录，不再触发下一题。

[ADR-0030](decisions/0030-guided-practice.md) 为新单题场次设置 `state.guidedPractice = true`。面试轮次增加可选字段 `skipped: true` 和 `hintLevel: 1 | 2`。跳过的问题仍然保留题面，`answer` 为 null，也不记录作答时间。单题练习查看提示后，已提交的回答仍写入问答记录，转写版本的 `confirmedForReviewAt` 为空。已有场次继续使用保存的状态，字段缺失时沿用既有行为。

外部录音的 `transcripts` 和上传场次一一对应。原始结果和首份 raw 版本在同一事务写入。发言的服务商标签保存在 `speaker_label`；角色为 `unknown`，原始版本的确认时间为空。每段发言通过版本关联到同一份录音。没有识别到发言时保留原始录音和空版本，任务以 `raw_empty` 结束，不创建校对或复盘内容。

文字面试结束时，在同一事务内追加对应的首个 mock 或 retake 版本，按出现顺序保存发言与问答。有独立作答时才确认该版本并排入复盘队列。问答中的发言 ID 由服务端从该版本生成，追问外键限定在同一版本。未提交的回答对应空的发言 ID 数组。说话人由交互角色确定，纯文字记录的时间精度为 `none`，音频起止位置为空。回答提交的服务器时间保存在场次对应轮次的 `answeredAt`。

校对确认在一个事务中保存发言、问答边界和复盘任务。第一次确认同时结束这场录音等待校对的后台任务。后续校对从最新版本开始，旧版仍可直接查看。拆分共用原发言的可用时间范围，合并使用所含发言的范围；两者均按分块精度保存。只要有来源缺少时间，就留空。

### 2.4 复盘与反馈

| 表 | 关键字段 | 说明 |
| --- | --- | --- |
| `reviews` | `owner_id`, `project_id`, `interview_id`, `revision_id`, `resume_id?`, `jd_id?`, `role_id`, `role_config_version`, `questions_version`, `rubric_version`, `prompt_refs`, `idempotency_key`, `status`, `completed_at?` | 每个用户和复盘幂等键只对应一份报告。资料版本沿用面试开始时的选择。 |
| `review_items` | `owner_id`, `review_id`, `revision_id`, `qa_item_id`, `status`, `criteria`, `retrieval_snapshot`, `calls` | 同一问答在一份报告中只保存一次。归档本题评价要点原文、检索结果，以及生成和核验各自实际使用的模型、参数、PromptRef、调用标识和用量。没有候选人回答时调用列表为空。 |
| `findings` | `owner_id`, `review_id`, `qa_item_id`, `stage`, `draft_finding_id?`, `proposal?`, `decision?`, `finding?`, `validation_errors`, `verdict?`, `verdict_reason?`, `next_action?` | 草稿保留模型原始提案，核验行关联本题的草稿并保留原始裁决。通过引用校验的判断存入 `finding`，含技能、评价要点、原话字符区间、段落版本和建议。撤回、证据不足的核验行没有有效判断。 |

追问的有效判断自复盘提示词第 4 版起还记录 `questionQuote` 与 `questionUtteranceId`，对应本轮面试官题干。第 5 版起，追问的知识错误还要求 `mistakenQuote` 对应本轮回答证据中的具体错误说法。第 7 版起主问题的知识错误也要记录本轮错误原话。可独立推导的知识错误可以在 finding JSON 保存 `demonstration`（题设、步骤、结果），并记录本轮题干引文；核验 decision 里的 `replay` 保存独立复算。此时外部段落引用可为空。旧报告按生成时的字段读取。

第 8 版起，核验决定可记录 `quantityCheck`，包含题干中的两个数、运算符和回答原文中的数，或 `notApplicable` 说明无法直接复算的原因。正向判断和知识错误若涉及题干至少两个数字和本轮带数字的回答引文，缺少此项时降为证据不足。项目路线快照里的练习可带 `duty`，用于按职责选题。两项均为兼容旧数据的 JSON 扩展，无需迁移或改写历史记录。

每题的两阶段判断与检查点一起提交。最后一题完成后，报告状态、学习任务与技能观察在同一事务发布。业务查询只返回 `completed` 报告。正向观察使用本题候选人的发言 ID，问题观察和后续任务使用核验条目 ID，二者都保留可回查的来源。

### 2.5 学习

| 表 | 关键字段 | 说明 |
| --- | --- | --- |
| `learning_tasks` | `owner_id`, `project_id`, `skill_id`, `origin`(`checklist`/`finding`), `origin_finding_id?`, `activity`(`learn`/`re_answer`/`supply_facts`/`clarify`), `status`(`pending`/`completed`/`resolved`), `resolved_by_review_id?`, `resolved_at?` | 复盘发布时每条有后续行动的反馈生成一个 `pending` 任务，保存 `instruction`。补充经历或澄清分析完成后改为 `completed`。复测复盘发布时，复测题上某技能有保留的正向反馈且没有保留的问题反馈，原题及其此前各次复测上该技能的 `pending` 任务改为 `resolved`，记下关闭它的复盘和时间（O1-17，ADR-0028）；`status` 为 `resolved` 当且仅当两列都有值，复合外键限制复盘属于同一账户和项目。复盘页和学习空间把同一场复盘、同一技能的 `learn` 任务合并显示为一项。短课通过 `lessons.learning_task_id` 回查这项任务。 |
| `action_plans` | `owner_id`, `project_id`, `review_id`, `route_version?`, `route?`, `items`, `prompt_ref`, `model`, `created_at` | 学习规划对一份复盘的后续行动给出的顺序（O1-17，ADR-0028），只追加。`items` 按顺序保存合并键（`learn:<技能>` 或 `<行动>:<反馈 ID>`）、行动、技能、反馈 ID 和一句理由。`route` 是当时的准备路线快照（方向和技能），`route_version` 为 `plan-<项目 ID>#<路线内容哈希>`，没有准备路线的旧项目两者都为空。每份复盘每个 PromptRef 至多一行，显示时取最新的一行；复合外键限制复盘属于同一账户和项目。 |
| `lessons` | `owner_id`, `project_id`, `skill_id`, `learning_task_id?`, `source`, `role_config_version`, `content`, `retrieval`, `prompt_ref`, `model`, `idempotency_key` | 完成时写入，ID 与后台任务相同。任务状态由 `jobs` 保存。来源为技能或复盘反馈，来源任务的复合外键核对账户与项目。JSON 正文包含每步和整课引用的段落 ID、可选题和讲解。图示保存流程图（节点、连线和方向）、时序图（参与者和按顺序的消息），或可校验的数值系列、版式数据。2026-11-24 以前的课程保存 Mermaid 源码，读取时转换成流程图或时序图（ADR-0027），无需迁移。无题课程的课后练习数组为空。路线来源的新课在 `content.target` 保存原练习 exercise 和评价点 criteria，老课与复盘来源允许没有该字段。`retrieval` 保存当时的检索快照。评价要点都已讲到但仍有审课意见时，`content.reviewNotes` 保存剩余意见的引用原文、修改意见和所在步骤 ID。账户内幂等键唯一。 |
| `lesson_step_answers` | `owner_id`, `lesson_id`, `step_id`, `response` | 每位学员在每个有随堂题的步骤保留最近一次提交。复合外键限制课程归属，重复提交更新同一行。选择题须匹配原有选项，简答题须有正文。 |
| `lesson_messages` | `owner_id`, `lesson_id`, `turn_id`, `step_id`, `role`, `content`, `cited_passage_ids text[]`, `created_at` | 一轮问答共享 turn ID，用户问题与助教完整回答一次写入。引用按课程快照校验。以账户、课程、轮次和角色为主键。 |
| `lesson_progress` | `owner_id`, `lesson_id`, `step_id`, `updated_at` | 学员在每节短课当前读到的步骤（O1-26），以账户和课程为主键，翻到新的一步就覆盖，往回翻也覆盖。`step_id` 须是该课的步骤 ID 或 `practice`（课后练习页）。复合外键限制课程归属。只是当前位置，不是学习证据，不写 `skill_observations`，不改变技能状态和复测要求。项目主页按 `step_id` 在课程步骤中的位置显示“第 n / m 步”，读到课后练习时显示“已读完 m 步”。 |
| `practice_attempts` | `owner_id`, `lesson_id`, `attempt_id`, `item_index`, `step_id?`, `previous_attempt_id?`, `response`, `is_correct?`, `retry_suggested`, `feedback`, `created_at` | 记录随堂与课后尝试。随堂记录保存步骤 ID 和下标；课后记录按练习下标定位。新提交追加一行，重放相同请求可复用。重试须关联同账号、同课程、同题且曾返回提示的尝试。旧记录的步骤与前次标识为空，按原课后记录读取。 |
| `fact_supplements` | `id`, `owner_id`, `project_id`, `review_id`, `qa_item_id`, `finding_id`, `skill_id?`, `kind`, `text`, `created_at`, `analysis?` | 每次提交追加一条用户自述。外键固定账号、项目、报告、问答与反馈。分析成功后写入一次结果、逐字引文、模型、PromptRef 和调用 ID |

新课的 `lessons.content.independentJudgment` 保存备课时确定的独立判断目标，旧课可以没有此字段。新生成任务的 `jobs.state.plan` 记录备课方案与调用标识；对实际候选题执行独立审题时，`transfer` 记录判断、题面依据与调用标识。公开课程只保留通过审题的题目。

有流程图或时序图的新课步骤可带 `steps[].focus`（O1-23）：按讲解词断句（句号、问号、叹号、分号或换行，与朗读接口的 `sentence` 参数用同一函数），每句一项，写流程图节点 `id`、时序图消息序号（从 1 起）或 null，最多 12 项。课堂播放时按图中节点和消息的先后展开到已讲到的最远一项、高亮当前句的对象，最后一句显示整幅图；指向不存在的节点、格式不对或句数对不上时，该句只是不高亮，不改指别的节点，也不影响发布。格式不对的项在校验时记为 null，不触发重写。旧课没有此字段，按原样播放，无需迁移。

有互动演示组件的步骤带 `steps[].widget`（O1-25，ADR-0026）：`html`（完整文档，最多 48000 字符）、`config`（`type` 为 simulation 或 walkthrough、`title`、初始 `state`、一句 `summary`、讲解可指向的 `targets`）、一句 `description`、每句讲解一项的 `cues`（显示、高亮、注释、设置状态或 null）、生成它的 `promptRef` 和 `model`。保存前程序检查大小、结构、配置和禁止内容；讲解指令只保留指向已声明元素和状态键的项，并按发布时的讲解句数截断。编课草稿中的 `widgetPlan`（类型和要演示什么）只用于生成，发布时去掉；修订稿把它换到别的步骤（位置和标题都变）时，已生成的组件不再使用；同一步里改了措辞时保留组件交给复审。任务检查点的 `widget` 记录生成结果或退回原因（`external`、`navigation`、`form`、`too_long`、`structure`、`config`、`script`、`contract`、`generation_failed`）和调用 ID；配置不通过时另记 `detail`，写明缺少配置块、JSON 无法解析、哪个字段不合格（字段路径和问题类型）或哪些 `targets` 在页面中找不到，不含组件内容。组件为自己使用在配置里多写的键不影响校验，保存时去掉。旧课没有这些字段，无需迁移。

备课中的 `visualExperiment` 可选调容量、换事件顺序或 `widget`（另写互动演示组件），也可为空。两者继续存于 `steps[].diagram`。前者保存到达量、初始容量、可选的对照容量、等候上限与单位，后者保存初始对象与两个设值或复制操作。页面从初始条件计算，学员临时选择的容量和顺序只留在当前步骤。旧格式无需迁移。

新一轮审课的 `reading` 保存首段口播名称的释义核对，以及可选的两份条目清单、单向差异原句和原稿点名的条目。姓名或产品名可以直接标为标签。程序从这些清单推导最小修订，与模型提出的其余修改一并进入既有复审流程。历史审课记录可没有此字段。

新任务在备课检查点用可空的 `timeFocus` 记录本节是否需要学员根据观察时点作决定。每轮成稿审校在 `timeCheck` 中记录当时看到什么、后来可能发生什么以及决定所需的证据。已经讲到的先后顺序指向该轮稿件中的句子编号；相关但缺讲时保留修订意见。旧检查点允许省略以上字段。

课程审校的 `delivery` 保留条件对照和首次口头释义。条件对照记录行动、同一局部情境、两处原文及分别按原文所得的决定。口播记录术语和学员当时能听到的释义，缺失时保留改稿意见。两项均可不适用，旧检查点可省略整个字段。

第 4 版路线开课任务在入队时保存 `previousLessonId`，取相同账户、项目、技能来源的紧邻前一节版本。空值表示当时尚无可用课程；稍后恢复也按空值处理。发布时可选的 `content.previousLesson` 含该版本的 ID 和路线标题，供回看。候选单选题先保存仅凭题干得到的 `solution`，再记录见到选项后的独立选择；与本题参考答案不符时省题。选择一致时另存单独核对所选答复的 `choiceCheck`，发现事实冲突也省题。审课记录 `reviews` 按需核对统计结论、指标来源和前后课的实际判断。

### 2.6 系统

| 表 | 关键字段 | 说明 |
| --- | --- | --- |
| `jobs` | `owner_id`, `type`, `status`, `step`, `payload jsonb`, `state jsonb`, `idempotency_key`, `attempts`, `max_attempts`, `run_after`, `locked_by`, `claim_token`, `heartbeat_at`, `last_error` | `(type, idempotency_key)` 唯一。入队时由服务端将会话用户 ID 加到业务幂等键前，同一用户重复提交返回第一次的任务。 |
| `llm_calls` | `owner_id?`, `eval_run_id?`, `invocation_id`, `attempt`, `provider`, `purpose`, `requested_model`, `response_model?`, `system_fingerprint?`, `params jsonb`, `prompt_ref`, 四项 token 用量、`cost_usd?`、`pricing_period?`、`price_version?`、`latency_ms`、`called_at`、`status`、`finish_reason?`、`error_code?`、`provider_status?`、`provider_error_type?`、`related_type?`、`related_id?` | 每次实际尝试一行，`(invocation_id, attempt)` 唯一，所属用户和运行 ID 恰有一个。用户按 `(owner_id, called_at)` 汇总。 |

任务的 `payload` 保存初始输入，`step` 和 `state` 一起保存下一步和恢复所需的 JSON 对象。只有运行中的任务持有 `locked_by` 和 `heartbeat_at`。每次认领分配新的 `claim_token`。等待用户时保留本次令牌用于确认，其他非运行状态清空令牌。数据库约束检查这些字段与状态的一致性。每阶段的认领次数保存在 `attempts`，默认最多 3 次，用户确认继续后新阶段从 0 开始计数。`last_error` 保存稳定的应用错误码。

用量字段是 `cache_hit_input_tokens`、`cache_miss_input_tokens`、`output_tokens` 和 `reasoning_tokens`。缺失值保留为 `NULL`。费用按请求开始时的美元费率估算并保存至九位小数，离线模拟费用为零。汇总同时返回已知费用和费用未知的调用数。失败及取消记录只保存分类、可用的服务端状态码和服务错误类型 `provider_error_type`（如 `timeout`、`connection.ECONNRESET`、`api.server_error`），不保存错误消息或响应正文。

评测运行记录以文件形式保存在 `eval/runs/`（见 evaluation-protocol.md），不入库，便于随代码版本一起提交和重放。

文字复盘按“案例 ID、实验条件”保存一份最终输出。同一案例的两组共享输入快照，失败的条件保留原因。运行清单记录数据来源、模型适配器、输入与设置哈希及冻结清单哈希，续跑时核对这些字段。模型指纹偏离冻结记录时，清单用 `affectedCaseIds` 标出已执行的案例。

## 3 不变量（必须由代码和测试保证）

1. **隔离：** 任何用户数据的读写都按 `owner_id` 过滤；后台任务使用任务记录中的 `owner_id`。
2. **只转写一次：** `transcripts.media_asset_id` 唯一；已有 `provider_task_id` 时不得再次提交。
3. **版本不可变：** `transcript_revisions`、`utterances`、`project_documents`、`reviews`、`findings` 创建后不修改内容（状态字段除外）。修正产生新版本。
4. **报告可追溯：** 每个 `review` 引用确切的 `revision_id`、`rubric_version`、`role_config_version`、提示词引用和模型；新版本转写生成新报告，旧报告关联不变。
5. **证据真实：** finding 的 `evidence.utteranceId` 必须属于该报告的 `revision_id` 且是候选人发言；`quote` 必须能在发言文字中按 `charStart..charEnd` 取到。音频范围只由发言时间推导。
6. **不越界判断：** `verdict = insufficient_evidence` 或 `withdraw` 的 finding 不进入技能“发现缺口”的推导，也不触发学习任务。
7. **技能状态推导：** 技能状态由 `skill_observations` 经 domain 纯函数推导；完成课程只增加 `lesson_completed` 观察，不能直接变为“已复测”。
8. **幂等：** 复盘、课程生成、转写任务都有幂等键，重复请求返回已有记录。
9. **评测隔离：** 数据库中不存放评测标注和隐藏事实；运行时检索只访问 `content/`。

## 个人面试资料

`personal_materials` 保存账户私有的正文、显示名、摘要、整理任务、完成时间、启用状态和可选的项目范围。相同账户内正文摘要唯一。空项目范围表示账户的所有项目。

`personal_material_items` 按账户和资料关联，记录原题、作者回忆或资料知识点、连续原文与起始字符位置、考点问法、同类判断名称、检索词和启用状态。只有整理完成的资料进入候选集，作者回忆只供回看。已发布课程中 `personalReferences` 保留当时供备课的条目和问法，和知识卡片引文分别展示。用户主动加入的课另存 `selectedTopic`，可直接定位到当时上传的原文。

`projects.material_topics` 只保存用户主动加入路线的考点快照，默认为空。原路线和既有技能标识保留。参见 [ADR-0021](decisions/0021-personal-interview-materials.md)。

## 准备板块与发布进度（O6）

`projects.intake_snapshot.sections` 是可选 JSON 字段。旧项目没有此字段，继续使用原路线。新项目保存生成任务 ID、当前简历与 JD 版本、递增的任务序号、首个可练技能 ID、与路线分区一一对应的板块、查漏状态、待确认信息和资料更新差异。每个板块记录职责、原文摘录、优先级、用户优先请求和生成状态。首题可能先于完整板块发布，空板块尚无可练技能。

`plan.areas[].topics[]` 可包含必要知识 `knowledge` 和来源 `readyCall`（调用 ID、尝试次数、PromptRef）。同批次已发布题目的技能标识和评价依据保持不变。工作队列按账户、项目、生成任务和序号去重，不在队列参数中重复存放简历。资料变化按 O5 归档旧版。无需数据库迁移。

## 面试类型与时间（O7）

沿用 interviews.state 的 JSON。session 可选，保存 round、可选的 minutes 和专项 areaId。plan 可记录 angle 和仅供对话定位的 contextSkillId，后者不进入问答的专业 skillIds。限时问题用 presentedAt 到 answeredAt 或 skippedAt 的区间计算已用时间。由时间触发的换题和结束可记录 time_budget。没有这些字段的旧场次按原行为恢复。

核心职责进度实时读取当前目录、独立回答和已核验的原话。重复职责只计一次，公共技能如果在新版题单中重新绑定，旧版问答不能使它通过。复测自动解除待办还需要核对同一道原题、同一 skillId 和 criterionId，且新回答在同一点没有仍未解决的问题。无需迁移。

## 题目与反问（O8）

沿用 `interviews.state`，新增字段均可选。题目中的 `publishedAt` 表示服务端发布时间，首次可见回执记录 `acknowledgedAt` 并修正 `presentedAt`，修正不超过 10 秒。旧记录沿用原计时。`decisionMs` 记录换题时已经用掉的处理时间。`prepared` 仅标记实际采用的预备题，未采用的结果只在任务内保存。

主问题的 `material` 保留现场材料，追问通过 `parentSeq` 取回。专业问答的 `reviewScope` 固定可评价的要点，空数组表示未指定专业要点，缺失字段则兼容旧场次。原题复测复用材料和范围，复盘把材料作为 `questionMaterial` 单独传入，原话仍只能取自候选人发言。

`closingLease` 防止多个页面同时生成反问回复，`closing` 保存一次跳过或已回答结果。反问不加入 `turns` 和归档转写，无需数据库迁移。

## 复练、出题恢复和复盘预览（O9）

`interviews.state.session.intent` 可选，`expand` 用于拓展新场景，`review` 用于复练薄弱点。题目计划在 `practice` 中可选记录指定的 `criterionId` 和 `newScenario`。正式发布的主问题仍通过 `reviewScope` 保存可评价范围。

由程序恢复的主问题可记录 `recovery`，以空调用引用与模型题区分。跳过无效追问可记录 `invalid_probe`。交互任务检查点可记录排队时长 `queueMs`、预备题取舍 `preview` 和校验类别 `issues`。这些字段均兼容旧记录。

复盘预览读取生成中报告已经保存的核验条目，沿用原有题目与证据引用。报告完成与下游进度同步发布。无需数据库迁移。

## 补题与追问依据（O10）

`projects.intakeSnapshot.sections` 可记录 `growthRequests` 和 `growth`。前者为待处理的请求，记录数量、可选的板块下标与自动补题目标，后者记录已完成的批次和最近一次新增的题数。每次发布追加到原有 `plan.areas[].topics`，原有考点标识和评价点顺序不变。模型草稿仍有限额，已发布板块可以继续增长。

每个新增考点都有独立的 `practiceId` 和生成引用 `readyCall`。可选的 `expansion` 保存批次、素材 ID 与版本、相对旧题的差异和核对调用引用。历史题是否独立作答按当前用户、项目和路线版本判断，早于最近 24 场的记录仍参与统计。

非 HR 正式轮次的追问建议附带 `probeReason`，保存本题或本次回答中的相应原话。材料核对提示词版本随产品复盘一起记录。以上字段兼容原有 JSON，未改表结构。

## 岗位范围（O11）

`projects.intakeSnapshot.internetTarget` 为可选的版本标识 `v1`。只有在当前资料已通过互联网岗位范围检查且准备计划可以发布时，才由服务端写入。无此字段的历史路线按原岗位与预置配置判断。保留旧快照，不迁移数据表。

### O12 练习与复盘快照

准备路线的 topic 可有 `format` 和版本化 `publicCard`。面试 plan 的 practice 可固定相同信息以及 `allowHandoff`。递进追问理由需要 `anchorQuote` 对应当次回答。面经场次保存 `materialInterview.materialId`，每个主问题保存 `materialQuestion.itemId` 和核对后的题面。选中的中性考点追加到本人项目的 `materialTopics`。普通场次不需要这些字段。

短课内容可有 `teachingBasis`，保存题型、知识点、易错点和专业出处。复盘检索快照中 `pinned=true` 标记与原题绑定的专业资料，记录来源版本，可省略未记录的页面查阅日期。复测保留同技能的卡片快照。旧项目、历史短课和复盘继续使用各自的快照。字段在既有 JSON 列中追加，没有修改关系表或历史迁移。

### O13 生成与等待状态

- 面试主问题和预备题可保存内部 materialCheck。仅包含同一题面材料的核验结论，不属于用户回答或转写。预备题有材料却无可用核验时重新生成。题目 recovery 可记录 wait_timeout。单步任务状态中的 timeoutRetry 和 freshBudget 用于同一版本的超时续跑。
- 板块任务可在检查点记录 indices。每次提交重新读取项目快照，已发布板块不撤销。动态题可以同时保存 readyCall 和版本化 publicCard。
- 短课任务载荷可选 brief 或 warmup，分别固定原考点的专业出处或练习和要求。修订检查点用 local 标识局部稿。复盘预览从已核验结果实时读取，不新增报告类型。
- 以上数据均使用现有 JSON 字段，旧记录可读，无表结构变动。

### O14 候补和核验记录

- InterviewState 可选 plannedMainCount 表示基本计划的主问题数。后续为候补，旧场次无此字段。新发材料题及恢复题保存可用的 materialCheck。
- 复盘任务键包含资料版本对应的转写标识、规则和各提示版本摘要。原始 PromptRef 仍随报告和调用保存。若成功纠正现场引文，核验决策留存 originalMaterialQuote 和最终 evidenceCheck。invalid_material_evidence 在展示中单独标记。历史记录不覆写。
- 分段短课载荷可含 staged，检查点新增 opening 和 openingAudit，完成时记录 openingCall 和 openingReview。旧任务沿用原流程。上述变化均在已有 JSON 字段中，无关系表迁移。
- 本地题库台账可选 leads 保存已核实的抽象考点及公开来源，leadIds 在提案中关联同岗位的相关线索。应用只读已发布的题库快照。

### O15 短课续稿

短课任务 generating 检查点新增可选 pendingDraft，保存已合并的首节及后续正文和对应调用记录。仅在首节已存在且续写完成时写入。读取时仍需首节和整课的审核流程，不向用户直接展示草稿。超时用现有任务错误码记录。无需数据库迁移。

### O16 审课与逐题检查点

沿用用户隔离的 `jobs.state`，不新增表。短课 `detached` 标记首审与组件分离，`widgetReview` 绑定成稿调用编号。修订记录保留定位结果和策略，`diagnostics` 记录执行恢复、结构错误类别、检查范围、意见归属和前后轮引用变化。用户原话与草稿只放在原有受保护的任务上下文里。

长复盘的 `reviewProgress` 按问答 ID 保存签名及各步骤的校验结果和调用元数据。签名含所属用户、报告、问题、回答、材料、检索、提示和模型设置。已完成单题的正式写入与清除中间记录在同一事务完成。轮询只取报告编号和公开状态，旧任务仍可从已持久化的单题继续。

### O17 教学复核与计时

沿用原有 JSON 列。旧短课计划可不带 boundaries。新计划按 criterion 编号记录依据、条件、反例和补救。审核意见增加 verify 与 related，后者只引用当前版本的句子和图中文字。rechecks 以 prior 序号指向上一轮待改项，edit 指向本轮阻断意见。moreIssues 表示仍有未列完的问题。诊断仅保留位置、变化类别、计数与计时，不能用未再引用推断已经修好。

面试回合可有 openQuestion。明确开放、旧记录的空范围、历史缺失的范围分别处理。重找评价点时核验结果的 selectedTarget 包含 criterionId 和 questionQuote，须匹配本题候选及当前提问原文。未确定时为 null，该题不据此计分。报告和既有回合不回写。jobs.state.reviewTiming 记录各问答的长度、是否有材料、等待、模型各阶段、写入、总时长和复用阶段。短课 diagnostics.timing 按检查点累积有效执行时间与各类模型调用耗时。并发阶段可重叠，已审核预览的可用时间不等于用户看到的时间。无需迁移。

### O18 预备状态与诊断

复用 jobs、lessons、review_items 和 findings，不修改数据库结构。lesson.prepare 与 lesson.generate 以同一资料签名互斥，排队时可以升为前台任务。公共成课只在明确选择后按本人和项目新建记录，状态保存 publicEdition 摘要与 auditRef。短课审核的 assessments 按序对应 edits，诊断位置只记录程序预定义的分类。未完成的旧版审核不与新版续稿混用，既有成课保留原版本。

新口头题可记录 spokenTargets。复测仅在确认过的多要求范围传递 recheckRequirements。现场题面引文和口头发问引文分开，二者都不能充当回答证据。review_items.calls 中的 coverage 以编号记录发现来源、要求、验证状态、撤留及修法检查结果。

review.advance 任务中的序号 0 用于本人授权和延时清理，正序号为各题。stages 只属于当前用户的临时核对。转入正式复盘须验证版本签名，并按最终转写重新绑定证据。完成、撤销或过期清理临时内容，运行计时与调用费用记录保留。

### O19 核验记录

沿用 jobs.state 的 JSON，不迁移表。新版实验检查点的 verification 有 scope 和 digest。前者包含任务身份、材料、选项和生成参数，后者还绑定规范化的进度对象。pendingVerification 按草稿记录 whole、listening、proof。只有成功合并的 audit 才能用于发布。proof 中的 checks、problems 用该版原文编号定位，另存只看口播的结果、调用标识和复用范围。诊断仅增加核验步数、问题类型、示例类型和复用情况。含原文的进度只在原用户任务内保存。

公共课文件的 verification 只留核验步数、提示引用与绑定内容、检索快照和策略的摘要。批准须另行核对完整文件散列。公共来源笔记只绑定公开题卡，不保存学习记录或个人事实。

### O20 课程练习和审核诊断

追加迁移 `0030_lesson_practice.sql`。新表 `lesson_practice` 以 `owner_id` 和 `lesson_id` 为联合主键，复合外键指向同一用户的课程。`enabled` 可空，空值跟随账户。`interview_settings.lesson_practice_chosen` 标记是否明确选择，旧账户已打开的设置保留。历史关闭状态无法区分默认值和主动关闭，保持关闭显示，允许重新选择。

- `digest` 绑定用户、项目、课程、版本、来源、考点和课稿。对象键顺序归一化，数组顺序保留。提交时从数据库重读和复核。原题、评价点和答案不采用浏览器传值。
- `request_id` 与 `started_at` 为按需出题的租约。出题限时 180 秒，195 秒后允许接管。只允许当次持有者在摘要匹配且没有已发布新题时写入 `variant`。保存单选题和四次模型调用的引用。失败记 `reason`，不改原课程。
- `practice_attempts` 的非负序号维持旧含义。-1 为不计分的原题自查，-2 为独立核验的新题，均在原课下按作答编号追加并去重。新题不能替代复测。既有课程、复盘、技能观察与作答不回写。
- `jobs.state` 的 `pendingVerification.comparison` 保留平行审核分支，合并后 `audit.comparison` 保存两路结果。整审匿名事件在 `diagnostics.counts.audits` 中最多保留 48 次，记录调用编号、策略、尝试、耗时、失败分组、规则、补交范围和结果。失败原文不写入日志。每阶段在本任务上保留至多八次完成耗时。被质疑的原句可以通过 `affected` 指向同稿内其他原句。
