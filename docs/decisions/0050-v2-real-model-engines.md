# ADR-0050：面向真实 DeepSeek 思考模型重构 v2 三大核心引擎

- 状态：提议
- 日期：2026-12-29
- 相关：[ADR-0003](0003-llm-deepseek.md)、[ADR-0049](0049-v2-general-studio.md)

## 背景

ADR-0049 在早期无真实模型联调阶段曾提出对高速交互、短课编排与产品复盘关闭思考模式（`thinking: 'disabled'`）并设置较矮的 `max_tokens` 上限，同时在产品复盘路径沿用 v1 COMP7607 学术法庭管线并在其上叠加 `coachInsight`。

使用真实 DeepSeek（`deepseek-flash`）完成全链路实测后，暴露出四类结构性问题：

1. **关闭思考模式与人为截断上限反而导致质量退化：** `thinking: 'disabled'` 在并发短课中产生逻辑错误；而此前 `lesson.compose` 截断纯粹源于 6144 token 上限过矮，开启 `thinking: 'enabled', reasoning_effort: 'low'` 且不发 `max_tokens` 后，3 岗位短课一次通过且逻辑完全自洽。
2. **产品复盘沿用 v1 学术法庭导致 40% 精神分裂与 33–75s 高延迟：** v1 强依赖静态 `rubric.yaml` 预置条目，当自由追问或现场材料超出静态目录时，`review.generate` 输出 `findings: []`，而 `coachInsight` 同步判 `no_hire`；且 4,500 字历史举证 prompt 导致单题复盘耗时飙升至 62–75s。
3. **短课 Schema 漂移与接线断层：** `compose-v2.ts` 与 `src/lib/interactive-lesson.ts` 复制了两套不一致的模拟器 schema，真实生成结果可能通过 `v2LessonContentSchema` 却在 `readLesson()` 触发 `lessonSchema.parse` 崩溃；且 3 个声明式模拟器未通过 `StageContext` 向 `tutor.chat` 上报实时交互状态。
4. **面试官历史正则围栏误杀强模型：** `interviewer/schema.ts` 的单问号与严格标点子串校验在真实模型下导致 HR 轮次连败提前结束、PM 轮次无效重试，且把动态阶段说明拼入 system prompt 破坏 DeepSeek Prefix Cache。

## 决定

### 1. v2 产品链路全面切回无上限思考模式（不破坏 `eval/`）

- `src/server/ai/deepseek.ts` 支持 `maxTokens` 可选：未配置时请求体不发送 `max_tokens`。
- `src/server/ai/config.ts` 将 v2 产品链路（`interview.*`、`lesson.compose`、`lesson.sanity`、`lesson.speak_back_check`、`tutor.chat`、`planner.role_scope`、`planner.outline`、`review.product`）统一设为 `thinking: 'enabled', reasoningEffort: 'low'` 且不设 `maxTokens` 上限；`account.verify_key` 保持 `disabled` + `maxTokens: 1`。
- `eval/` 所用的 `review.generate`、`review.verify`、`review.direct_baseline` 保持既有 `maxTokens` 与参数契约不变。

### 2. 新增独立 v2 统一产品复盘引擎（`runProductReview`）

- 保留 v1 `runReview` 专供 `eval/` 与学术复现；新增 `src/server/agents/reviewer/product.ts` 与 `src/server/pipelines/review/product-review.ts`，由 `createV2ReviewHandler()` 在 `scripts/worker.ts` 驱动。
- 单次无上限思考调用（`review.product`）采用**两层扁平 JSON 结构**（顶层并列 `findings`、`barSignal`、`deliveryCheck`、`strongRewrite`，避免三层深嵌套触发模型末尾漏闭合花括号），保证 `findings` 与 `barSignal` 同源一致、零精神分裂。
- `criterionId` 允许在超出静态 `rubric.yaml` 时填 `null` 并由程序落到该题通用技能兜底；程序层严格校验每条 `evidence` 在候选人原话中的精确字符区间（`locateQuoteSpan`）与音频时间戳，并过滤未检索的 `passageIds`，严守不伪造原话红线。
- 前端 `ReportReader` 在 `findings` 为空且教练结论为 `no_hire` / `borderline` 时不再展示“表现扎实 · 暂无明显硬伤”。

### 3. 统一 v2 短课单一 Schema、程序数值自检与助教状态接线

- `src/server/agents/tutor/compose-v2.ts` 直接复用 `src/lib/interactive-lesson.ts` 的模拟器 schema，并在 `runV2LessonPipeline` 发布前强制 `lessonSchema.parse(content)`；`budget_sim` 生成阶段仅允许 `linear` / `clamp` 公式。
- 新增纯函数 `checkV2DiagramCoherence` 检出死滑块、默认态全预警、无异常交错轨迹或故障环节误标 `ok`，传入 `lesson.sanity` 并允许通过 `diagramFixes` 局部修复图示；`defaultSanityTimeoutMs` 调整为 35s。
- `StageContext` 暴露 `reportWidget`，3 个 v2 模拟器实时上报当前滑块/步骤/排障状态给 `tutor.chat`；`src/server/services/lessons.ts` 将 v2 prompt 版本与 `LESSON_FORMAT` 纳入缓存 `basis`。

### 4. 精简面试官脆性校验与保住 Prefix Cache

- `src/server/agents/interviewer/schema.ts` 在 session 面试中放宽自然两拍追问（≤ 2 个问号）与标点/空白容错的原话锚定，保留状态机、追问上限、禁止编造 `basis` 与防重复等核心程序不变量。
- `buildInterviewerGuidance` 从 system prompt 移至 user JSON 的 `interviewerGuidance` 字段，保持 system prompt 跨轮稳定以命中 DeepSeek Prefix Cache；`checkMaterial` 超时放宽至 12s；`closing.ts` 明确 `suggestion` 必须为候选人反问团队视角并增加人称反转程序过滤。

## 影响

- **真实模型实测结果（`deepseek-flash`，无上限思考）：**
  - 复盘 5 个真实案例从“40% 精神分裂 + 33.5s 中位（最高 74.9s）”提升为 **5/5 一次通过、0 精神分裂、0 伪造引文、中位 11.3s、成本下降 3x–10x**。
  - 短课 4 岗位实测（含设计表单与 Redis 锁定制课）实现 **4/4 一次生成、100% `lessonSchema` 兼容、0 数值自洽异常、0 超时回退**。
  - 面试官 Backend / PM / HR 实测实现 **HR 完整走完不早退、反问人称 100% 准确、Prefix Cache 命中生效**。
- **向后兼容：** 零数据库 schema 迁移，零影响 `research/comp7607-v1.0.0` 与 `eval/` 冻结评测链路。
