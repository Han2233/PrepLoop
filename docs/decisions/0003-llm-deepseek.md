# ADR-0003：大模型使用 DeepSeek，官方 openai SDK 直连

- 状态：已接受
- 日期：2026-11-19
- 相关：[open-questions Q1](../open-questions.md)、[ADR-0002](0002-tech-stack.md)、[architecture.md 第 7 节](../architecture.md)、[evaluation-protocol.md 第 5 节](../evaluation-protocol.md)

## 背景

小组决定大模型只用 DeepSeek，不需要支持切换服务商。DeepSeek 的现状（2026-11-19 核对 [官方文档](https://api-docs.deepseek.com/)）：

- 模型名只有 `deepseek-flash`（当前为 DeepSeek-V4.1-Flash-1017）和 `deepseek-v4-pro`（当前为 DeepSeek-V4-Pro-0813）。`deepseek-chat` / `deepseek-reasoner` 已于 2026-07-24 退役。
- **没有可固定的版本号：** API 只接受别名，别名背后的模型会被直接替换。`deepseek-flash` 在 2026-09-10 和 2026-10-17 各换过一次，官方说明它总是指向最新模型。
- 默认开启思考模式。关闭方式：`reasoning_effort: 'none'` 或 `thinking: { type: 'disabled' }`。思考模式下 `temperature` 不生效。
- `response_format` 只支持 `text` 和 `json_object`，**不支持按 JSON Schema 约束**。提示词中必须出现“json”并给出示例；模型输出不是合法 JSON 时，返回内容可能为空白。
- 响应包含 `model`、`system_fingerprint`；用量包含 `prompt_cache_hit_tokens`、`prompt_cache_miss_tokens`、`completion_tokens_details.reasoning_tokens`。
- 没有 `seed` 参数。
- 价格按缓存命中输入、缓存未命中输入、输出分别计价，并区分 UTC 高峰与低谷时段（低谷为高峰价格的一半，周末和中国法定节假日全天按低谷计）。

## 决定

1. **客户端：** 使用官方 `openai` npm 包，`baseURL` 指向 DeepSeek，只用 **Chat Completions** 接口（`client.chat.completions.create`）。不使用 Responses API，不使用 Vercel AI SDK 或其他多服务商抽象库。依赖在 M0-04 中安装。
2. **只有一家服务商：** `src/server/ai/` 只包含 DeepSeek 实现和 FakeLLM，不做服务商注册表或多服务商配置系统。业务代码仍只调用 `generateStructured` / `streamChat`，以便统一记录调用和在测试中替换为 fake。
3. **模型与思考模式（小组决定）：** `deepseek-flash`，**开启思考模式**，所有用途使用同一个模型，模型名由环境变量 `DEEPSEEK_MODEL` 配置。具体参数（`reasoning_effort`、`max_tokens` 等）在实现和开发集调试时确定，正式实验冻结前固定。需要注意：
   - `deepseek-flash` 跟随最新版本，比 `deepseek-v4-pro` 更换得更频繁，评测协议 5.1 的指纹检测和交替运行必须落实；
   - 思考模式下 `temperature` 不生效，思考 token 按输出计费；
   - 官方文档没有说明思考模式下 `json_object` 的行为，由 M0-04 的冒烟脚本验证；不可用时改为从回答文本中提取 JSON 再做 zod 校验。
4. **结构化输出：** 使用 `json_object` 模式。提示词附上由 zod schema 生成的说明（zod 4 的 `z.toJSONSchema()`）和示例；显式设置 `max_tokens`；返回空白内容、`finish_reason = 'length'` 或 zod 校验失败时按策略重试（默认 1 次），仍失败则记为失败调用。
5. **调用记录：** 每次调用在 `llm_calls` 中保存请求的模型别名、响应中的 `model` 和 `system_fingerprint`、`reasoning_effort`、temperature 等参数、缓存命中与未命中 token、输出 token、思考 token、耗时、调用时间（UTC）。
6. **成本计算：** 价格表放在代码配置中，注明核对日期和来源链接，按调用时间判断高峰或低谷。价格变化时更新价格表，历史记录不重算。
7. **DeepSeek 特有字段：** `reasoning_content`、缓存 token 等不在 openai SDK 的类型中，在适配层用 zod 解析，不要用 `any` 或 `@ts-ignore` 绕过。

## 2026-11-20 开发验证

使用两条合成短消息调用正式 Chat Completions 接口。两次均显式开启思考模式，均在第一次尝试成功，返回的模型为 `deepseek-flash`，指纹为 `bc19ba97cbe016479903222bb1578db6`。

| 开始时间（UTC） | 模式与结果 | 输入 token（命中 / 未命中） | 输出 token（其中思考） | 耗时 | 估算费用（美元） |
| --- | --- | --- | --- | --- | --- |
| 09:52:03 | `json_object` 返回 `{"status":"ok"}`，通过严格 zod 校验 | 0 / 131 | 24（18） | 769 ms | 0.0000681 |
| 09:54:04 | 流式正文返回 `OK`，流结束时收到了用量 | 0 / 39 | 27（25） | 993 ms | 0.0000441 |

开发阶段复盘生成、核验和直接提示基线共用 `high` 和 4096 个最大输出 token。O1-02 的开发上限已由 [ADR-0016](0016-review-demonstration.md) 调整，正式实验按冻结协议另行记录。

费率快照按 UTC 工作日的 01:00–04:00 和 06:00–10:00 使用高峰价，区间右端属于低谷。周末和中国公休假日全天使用低谷价，日历覆盖 2026–2027 年。缺少用量、适用费率或所需假期日历时保留空费用。这里的费用是按公开单价计算的估算值。[DeepSeek 价格](https://api-docs.deepseek.com/quick_start/pricing/) · [2026 年放假安排](https://www.gov.cn/gongbao/2025/issue_12406/202511/content_7048922.html) · [2027 年放假安排](https://www.gov.cn/zhengce/content/202611/content_7085101.htm)

## 考虑过的其他方案

| 方案 | 不采用的原因 |
| --- | --- |
| Vercel AI SDK + `@ai-sdk/deepseek` | 只用一家服务商，多服务商抽象用不上；大版本更新频繁（npm 上已到 7.x），模型训练数据中多是旧版 API，Codex 容易写出过时代码；与我们自己的 `src/server/ai` 形成两层封装 |
| 直接用 `fetch` 调 HTTP 接口 | 需要自己处理重试、超时和流式解析；openai SDK 是 DeepSeek 官方示例使用的客户端 |
| `deepseek-v4-pro` | 版本更稳定、能力更强，但更慢更贵；小组选择 flash |
| 关闭思考模式 | `temperature` 可控、延迟更低、JSON 输出有明确文档；小组选择开启思考模式 |

## 影响

- **实验复现（最重要）：** 无法固定模型版本是本项目的已知局限。评测协议第 5 节的应对措施：记录每次调用的 `system_fingerprint`；同一案例的两种条件交替运行；运行中检测到指纹变化时停止，并重跑受影响的批次；冻结清单记录别名、观察到的指纹和 DeepSeek 更新日志中的版本名；报告中说明这一局限。
- **语音：** DeepSeek 不提供语音识别和合成，Q2、Q3 仍待决。
- **隐私：** 简历、岗位描述、转写文字会发送给 DeepSeek API 处理。邀请试用参与者时需告知，并只使用虚构或经同意的数据。
- **ESLint：** `openai`、`ai`、`@ai-sdk/*` 等包只能在 `src/server/ai/`、`src/server/speech/` 中导入。
