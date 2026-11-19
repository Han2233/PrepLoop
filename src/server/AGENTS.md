# src/server 规则

服务端核心代码。这里的代码需要在三个环境中运行：Next.js 服务端、`pnpm worker` 后台进程、`eval/` 脚本与 Vitest。详细设计见 `docs/architecture.md`。

## 分层（ESLint 会检查导入方向）

| 目录 | 职责 | 要点 |
| --- | --- | --- |
| `next/` | 唯一可以导入 `next/*` 的服务端目录 | `requireOwner()`、会话读取、请求工具 |
| `services/` | 用例 | 签名 `fn(ctx: ServiceContext, input)`；负责权限、事务、调用 pipeline、保存结果 |
| `domain/` | 纯业务逻辑 | 无 IO、无副作用、不读时间（时间作为参数传入）；必须有单元测试 |
| `pipelines/` | 与持久化解耦的核心流程 | 输入完整的内存上下文和依赖，输出结构化结果；不读写数据库（评测复用） |
| `agents/<agent>/` | planner / interviewer / reviewer / tutor | `prompts.ts` + `schema.ts` + `index.ts`；不自行查库 |
| `ai/`、`speech/` | 外部服务适配层 | 唯一可以导入服务商 SDK 的地方；必须提供 fake 实现 |
| `retrieval/`、`content/` | 知识卡片检索、内容加载 | 只读 `content/`，绝不读 `eval/` |
| `storage/` | 文件存储 | 本地磁盘实现；下载需支持 Range |
| `jobs/` | 后台任务 | 处理器按步骤可恢复、幂等 |
| `db/` | schema 与 repositories | repository 函数必须接收并过滤 `ownerId` |

## 必须遵守

- **ownerId：** 只来自会话（`requireOwner()`）或后台任务记录；不能从请求体、查询参数或模型输出中获得。读取他人资源返回“不存在”。
- **环境变量：** 只通过 `env.ts` 的 `getEnv()` 读取；新变量同时加到 `env.ts` 和 `.env.example`。
- **模型调用：** 只通过 `ai/` 的封装函数，以便记录 token、成本、耗时和 PromptRef。输出必须用 zod schema 校验。
- **提示词：** 修改内容必须提升 `version`；提示词示例不能来自测试集。
- **程序控制规则：** 追问上限、状态转换、结束条件、引用校验由代码实现，不交给模型。
- **不伪造：** 时间戳不足时不生成精确位置；“没有讲到”不推断为“不会”。
- **数据库：** schema 改动后运行 `pnpm db:generate` 生成迁移，并更新 `docs/data-model.md`；不要修改已合并的迁移文件。
- **日志：** 不记录 API key、完整简历、完整转写文本等敏感内容。
- **测试：** 不访问真实服务和外网；用 fake 适配器。涉及用户数据的功能必须测试跨用户隔离。
