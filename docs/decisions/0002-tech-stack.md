# ADR-0002：技术栈与工程约定

- 状态：已接受；课程图示不再用 Mermaid，见 [ADR-0027](0027-own-flow-and-sequence-diagrams.md)
- 日期：2026-11-19
- 相关：[实现方案第 7 节](../background/implementation-plan.md)、[architecture.md](../architecture.md)

## 背景

实现方案指定 Next.js、React、TypeScript 和 PostgreSQL，Docker 部署到常驻服务器，模型和语音服务使用可替换的适配接口。其余选型需要在开发开始前固定，避免不同 Codex 会话各自引入不同的库。

## 决定

| 方面 | 选择 | 说明 |
| --- | --- | --- |
| 运行时 / 包管理 | Node 22、pnpm 10 | 版本由 `.nvmrc` 和 `packageManager` 字段固定 |
| 框架 | Next.js 16 App Router、React 19 | **不启用** `cacheComponents` / `partialPrefetching`（见下文） |
| 语言 | TypeScript strict + `noUncheckedIndexedAccess` | |
| 样式 / 组件 | Tailwind CSS 4；按需引入 shadcn/ui；图标 lucide-react | 使用系统字体栈，不在构建时下载 Google Fonts；视觉规范见 [frontend.md](../frontend.md) |
| 数据库 | PostgreSQL 17（`pgvector/pgvector:pg17` 镜像） | 向量检索默认不用，镜像预留扩展 |
| ORM / 迁移 | Drizzle ORM + drizzle-kit | 类型安全、贴近 SQL，便于写 `FOR UPDATE SKIP LOCKED` 等任务队列语句 |
| 校验 | zod 4 | 环境变量、API 输入、模型输出、内容文件、评测数据统一使用 |
| 模型调用 | DeepSeek，官方 `openai` SDK（Chat Completions），只在 `src/server/ai/` 使用 | 见 [ADR-0003](0003-llm-deepseek.md) |
| 认证 | better-auth（邮箱 + 密码，邀请制），Drizzle 适配器 | M0-03 实施；若遇到阻碍，可新增 ADR 改用其他方案 |
| 后台任务 | 基于 PostgreSQL 的自建任务表 + 独立 worker 进程 | 实现方案要求数据库认领、心跳、状态保存和恢复；不引入 Redis |
| 检索 | 标签过滤 + BM25 词法检索 | 确定性、可复现；需要向量检索时另立 ADR |
| 课程图示 | Mermaid | 模型生成稳定，前端渲染成本低 |
| 测试 | Vitest（单元/集成）、Playwright（端到端，M2 起） | 数据库测试基建由 M0-02 决定（推荐 PGlite） |
| 代码风格 | ESLint（next + 分层规则）+ Prettier | Markdown 不经 Prettier 格式化（中文表格重排会产生大量无关改动） |
| CI | GitHub Actions：`pnpm check` + `pnpm build` | |
| 部署 | Docker Compose（app、worker、postgres），M6 实施 | |

### 为什么不启用 Cache Components

`create-next-app` 16.4 默认开启 `cacheComponents` 和 `partialPrefetching`。在这种模式下，读取会话（cookies）的页面必须放在 `<Suspense>` 中或使用 `use cache: private`，并通过即时导航校验。本项目几乎所有页面都是登录后的个人数据，几乎不存在可静态化的内容，开启后只增加复杂度和构建报错，而且这套模式较新，模型训练数据中示例较少。关闭后，读取会话的页面按请求动态渲染，行为直观。将来若有明确的性能需求可以再评估。

### 为什么评测运行记录用文件而不是数据库表

实现方案把“评测运行记录”列为需要保存的数据。本项目把它保存为 `eval/runs/<runId>/` 下的 JSON/JSONL 文件：正式运行结果可以随代码一起提交、审阅和重放，不依赖某个数据库实例；模型调用的成本统计仍可以在运行时写入 `llm_calls`。

## 考虑过的其他方案

| 方案 | 不采用的原因 |
| --- | --- |
| Prisma | 迁移和类型生成流程更重；任务队列需要较多原生 SQL |
| Redis / BullMQ 任务队列 | 增加一个需要部署和备份的服务；实现方案要求的数据库认领方案已能满足需求 |
| Auth.js | 也可行；better-auth 对邮箱密码、管理员创建账户和 Drizzle 的支持更直接 |
| 向量检索作为默认 | 增加嵌入模型依赖和不确定性，不利于实验复现 |

## 影响

- 新增重要依赖（框架、数据库、认证、服务商 SDK、UI 大型库）需新 ADR；小型工具库在 PR 中说明理由即可。
- `next dev` 会维护 AGENTS.md 中的 `nextjs-agent-rules` 区块，提醒按 `node_modules/next/dist/docs/` 中的文档编写 Next.js 16 代码，不要删除该区块。
