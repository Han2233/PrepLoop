# ADR-0049：PrepLoop v2.0 通用互联网面试工作室架构转向

- 状态：提议
- 日期：2026-12-28
- 相关：[ADR-0003](0003-llm-deepseek.md)、[ADR-0026](0026-model-generated-html-widgets.md)、[ADR-0039](0039-internet-careers.md)、[ADR-0048](0048-lesson-practice-and-audit.md)

## 背景

PrepLoop v1.0.0 围绕 HKU COMP7607 课程实验构建，在评测链路中施加了“零误报优先”的多阶段全量审核、全用途强制思考模式与较长的短课任务租约（360 秒）。在面向真实用户的日常面试备战场景下，这套偏研究型约束带来三个核心瓶颈：

1. **交互响应慢：** `src/server/ai/config.ts` 对全部 40 个 `LlmPurpose` 硬编码 `thinking: 'enabled'`，连密钥校验、面试出题/追问、课堂流式答疑和轻量路线提纲也承担思考 token 延迟。
2. **短课交付重：** 模型生成自由 HTML 互动组件（ADR-0026）并配多轮整课重审，链路长、重试成本高、租约占用久。
3. **岗位扩展易过拟合：** 面向全部互联网岗位演进时，如果在核心引擎中持续堆叠具体岗位的分支或正则规则，会迅速失控并削弱泛化能力。

与此同时，COMP7607 的正式研究评测要求代码、提示词、参数和冻结配置完全可复现，不能被 v2.0 产品化演进破坏。

## 决定

### 1. 冻结 v1.0.0 研究基线

- 在独立分支 `research/comp7607-v1.0.0` 上冻结 `v1.0.0` 版本，专用于 COMP7607 正式实验、复现与论文数据核验。
- 评测数据隔离与冻结协议（`eval/**`、`docs/evaluation-protocol.md`）保持不变；`review.generate`、`review.verify`、`review.direct_baseline` 的评测参数继续保持一致。

### 2. 解耦 v2.0 产品运行时与研究期零误报约束

- v2.0 产品运行时在 `feat/v2-studio` 上独立演进，面向真实求职练习的流畅度、可控成本与可恢复体验优化，不再把实验期的极限零误报多轮整审默认强加到每一步交互链路。
- 仍严格遵守项目红线：`ownerId` 隔离、不伪造引文与时间戳、所有模型输出经 zod 校验、所有外部调用经适配层并完整记录到 `llm_calls`。

### 3. 基于 `RoleArchetype` 的 100% 通用互联网岗位引擎（反过拟合铁律）

- 在 `src/lib/role-archetype.ts` 引入四个通用岗位原型（`RoleArchetype`）：
  - `engineering`（工程研发：后端、前端、客户端、运维/SRE、测试/QA、游戏开发等）
  - `ai_data`（AI 与数据：AI 应用、算法、大模型、数据开发、数据分析等）
  - `product_ops`（产品与运营：产品经理、运营、用户增长、广告、支付、商业化等）
  - `design_general`（设计与综合职能：交互/视觉设计、项目管理/PM 及其他通用互联网岗位）
- 通过确定性分类器 `classifyRoleArchetype()` 与原型画像 `archetypeProfile()` 统一驱动工作台默认草稿板模式（`code_sql` / `prd_metrics` / `arch_flow`）与追问施压维度，**核心引擎禁止写死具体岗位分支或岗位专用正则**；行业/岗位知识通过可插拔内容包（`content/` 与用户个人面经）注入。

### 4. 在 `src/server/ai/config.ts` 启用选择性 `thinking`

- 将 `generationParams()` 从全局硬编码 `thinking: 'enabled'` 改为按 `LlmPurpose` 显式配置 `'enabled' | 'disabled'`（仍只使用 DeepSeek，符合 ADR-0003）。
- 对高速交互与轻量结构化用途设为 `thinking: 'disabled'`：`account.verify_key`、`interview.question`、`interview.follow_up`、`interview.closing`、`tutor.chat`、`planner.role_scope`、`planner.outline`。关闭思考模式时，在生成参数与 DeepSeek 请求体中省略 `reasoning_effort`，仅发送 `thinking: { type: 'disabled' }`，并在 `llm_calls.params` 中如实记录。
- 对深度分析、核验、复盘、短课与规划匹配类用途（`review.*`、`lesson.*`、`planner.match`、`planner.prepare`、`planner.expand_section` 等）继续保持 `thinking: 'enabled'` 及既有 `reasoningEffort`。

### 5. 声明式互动微模拟器与两阶段短课流水线（含 Go/No-Go 回退门控）

- v2.0 短课从自由 HTML 源码生成与多轮整审，演进为**声明式互动微模拟器 + 两阶段短课生成流水线**，并将 v2 短课单次任务租约目标收敛至 `v2LessonLeaseMs = 90_000`（90 秒，保留现有 `leaseMs = 360_000` 供 v1 路径兼容）。
- 新增环境变量 `LESSON_FORMAT`（`interactive` | `drill_card`，默认 `interactive`）作为线上 Go/No-Go 灰度与回退开关：当声明式互动微模拟器的稳定性、时长或成本未达标时，可通过配置一键切换为精简 `drill_card`（训练卡片）交付，无需回滚代码。

## 考虑过的其他方案

| 方案 | 优点 | 缺点 |
| --- | --- | --- |
| 在同一主干上用特性开关同时承载 v1 论文实验与 v2 产品重构 | 无需维护研究冻结分支 | 每次优化交互延迟或短课链路都有破坏实验冻结与基线一致性的风险 |
| 继续对全部 40 个用途保持 `thinking: 'enabled'` | 参数形态单一 | 面试出题、追问和课堂答疑的首字与端到端延迟偏高，思考 token 成本浪费在轻量交互上 |
| 按 20+ 细分岗位在核心引擎里编写独立分支 | 针对少数演示岗位容易调出精细效果 | 严重过拟合、维护成本指数上升，且对开放互联网岗位和长尾职位失效 |
| 直接删除旧短课链路、不设 `LESSON_FORMAT` 回退门控 | 实现更短 | 声明式互动微模拟器在真实负载下若出现结构化失败率波动，缺少无代码回退手段 |

## 影响

- **配置与环境变量：** `src/server/env.ts` 与 `.env.example` 新增 `LESSON_FORMAT`，默认 `interactive`；不破坏现有任何变量。
- **AI 适配层：** `src/server/ai/config.ts`、`src/server/ai/deepseek.ts`、`src/server/ai/model.ts` 支持按用途开启或关闭 `thinking`，并保持 `eval/` 的 `frozenConfigSchema` 与 `llm_calls` 记录结构完全兼容。
- **共享领域模型：** 新增 `src/lib/role-archetype.ts`，供前后端共同引用（不依赖 `@/server/**`）。
- **后续复查：** Wave 1/2 落地声明式微模拟器与两阶段短课后，按真实延迟、结构化一次通过率与用户完成度评估 `LESSON_FORMAT=interactive` 的 Go/No-Go 达标情况。
