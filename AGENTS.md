# PrepLoop：Codex 工作指南

PrepLoop（面试练习室）是 HKU COMP7607 课程项目：一个 AI 面试练习 Web 应用，把**面试前学习 → 模拟面试 → 录音复盘 → 针对性补强与复测**连成闭环，首版面向后端开发和 AI 应用开发岗位。研究问题是：基于回答证据、岗位评价要点和检索资料的反馈，是否比同一模型的直接反馈更可靠。

本项目主要由 Codex 开发，5 位组员协作。本文件是所有任务都必须遵守的规则；细节在 `docs/` 中。

## 1 开始任何任务前

1. 在 [docs/roadmap.md](docs/roadmap.md) 找到对应的任务编号（如 `M2-04`），确认依赖已完成，读它的“内容”和“验收”。
2. 读与任务相关的文档：[architecture.md](docs/architecture.md)（分层与流程）、[data-model.md](docs/data-model.md)（数据与不变量）、[glossary.md](docs/glossary.md)（命名）。需求有疑问时以 [docs/background/implementation-plan.md](docs/background/implementation-plan.md) 为准。涉及界面的任务还必须读 [frontend.md](docs/frontend.md)。
3. **修改以下目录前，先读该目录的 AGENTS.md：** [src/server/AGENTS.md](src/server/AGENTS.md)、[eval/AGENTS.md](eval/AGENTS.md)、[content/AGENTS.md](content/AGENTS.md)。
4. 涉及 Next.js 的代码，先查 `node_modules/next/dist/docs/` 中对应的文档（见文末区块）。

| 文档 | 用途 |
| --- | --- |
| [docs/background/](docs/background/README.md) | 需求原文（proposal、实现方案、课程要求），**只读** |
| [docs/architecture.md](docs/architecture.md) | 目录结构、分层、Agent 规范、核心流程、测试策略 |
| [docs/data-model.md](docs/data-model.md) | 实体、字段、不变量 |
| [docs/glossary.md](docs/glossary.md) | 中英术语与代码命名，枚举取值 |
| [docs/frontend.md](docs/frontend.md) | 前端风格、设计变量、业务状态样式、组件、布局与文案规范 |
| [docs/roadmap.md](docs/roadmap.md) | 任务清单与验收标准 |
| [docs/evaluation-protocol.md](docs/evaluation-protocol.md) | 实验的数据隔离、冻结、运行记录和指标规则 |
| [docs/open-questions.md](docs/open-questions.md) | 需要组员决定的问题 |
| [docs/decisions/](docs/decisions/README.md) | 架构决策记录（ADR） |
| [docs/openmaic-reference.md](docs/openmaic-reference.md) | OpenMAIC 中哪些是反例、哪些不适用（**默认不需要读 OpenMAIC**） |

## 2 命令

```bash
pnpm install          # 安装依赖（Node 22，pnpm 10）
pnpm dev              # 本地开发 http://localhost:3000
pnpm check            # 格式检查 + lint + 类型检查 + 单元测试 —— 每次提交前必须通过
pnpm build            # 生产构建 —— 改动路由、配置、依赖或服务端/客户端边界时必须通过
pnpm test             # 只跑测试（vitest run）；pnpm test:watch 监听模式
pnpm format           # Prettier 自动格式化（Markdown 除外）
pnpm db:up            # 用 Docker 启动本地 PostgreSQL（或使用本机 PostgreSQL）
pnpm db:generate      # 根据 schema 生成迁移
pnpm db:migrate       # 应用迁移
```

组员主要在 Windows 上开发，部署在 Linux Docker 中：`package.json` 脚本和 `scripts/` 必须跨平台（用 Node/tsx 脚本，不写 bash 专用语法，不用 `VAR=x cmd` 形式设置环境变量）。

## 3 技术栈与结构

Next.js 16 App Router（未启用 Cache Components）· React 19 · TypeScript strict · Tailwind 4 · PostgreSQL 17 + Drizzle · zod 4 · Vitest · 大模型只用 DeepSeek（官方 `openai` SDK，只用 Chat Completions，仅在适配层）。选型理由见 [ADR-0002](docs/decisions/0002-tech-stack.md)、[ADR-0003](docs/decisions/0003-llm-deepseek.md)，新增重要依赖需要新的 ADR。

```
src/app/          路由与页面（很薄：鉴权 → 校验参数 → 调用 service → 渲染）
src/components/   UI 组件（不得导入 @/server/**）
src/lib/          前后端共享的类型与工具（不得导入 @/server/**）
src/server/       服务端核心：next/ services/ domain/ pipelines/ agents/ ai/ speech/ retrieval/ content/ storage/ jobs/ db/
content/          岗位配置与知识卡片（运行时只读）
eval/             评测数据与脚本（运行时代码不可读取）
drizzle/          迁移文件
docs/             文档
```

分层导入规则由 `eslint.config.mjs` 强制执行。**不要为了让 lint 通过而放宽这些规则或加 `eslint-disable`**；如果规则确实阻碍了合理的设计，停下来说明，需要时写 ADR。

## 4 红线（任何情况下都不能违反）

1. **用户隔离：** 所有用户数据按 `ownerId` 隔离。`ownerId` 只能来自会话或后台任务记录，不能来自请求参数或模型输出。访问他人资源返回“不存在”。
2. **评测隔离：** `src/**` 不读取 `eval/**`；测试集回答、标注、隐藏事实不得进入 `content/`、提示词、提示词示例、测试夹具或种子数据。
3. **评测数据由人编写：** 不要编写、修改或“预填”正式评测案例、标注、隐藏事实、冻结清单和正式运行结果。
4. **背景资料只读：** 不修改 `docs/background/`。需求变化写 ADR。
5. **可追溯：** 转写版本、简历/JD 版本、复盘报告和 finding 只追加不修改；每份复盘记录所用转写版本、评价规则版本、岗位配置版本、模型和 PromptRef。
6. **不伪造：** finding 的原话必须能在对应发言中定位；音频位置只由已保存的时间信息推导，精度不足时不生成精确时间；“没有讲到”不能推断为“不会”或“没做过”。
7. **程序控制流程：** 状态转换、追问上限（默认 2）、结束条件、权限和引用校验由代码实现；所有模型输出经 zod 校验后才能写入业务数据。
8. **外部服务走适配层：** 模型和语音服务只在 `src/server/ai/`、`src/server/speech/` 中调用，且都有 fake 实现；测试不访问真实服务或外网。大模型只用 DeepSeek，不做多服务商抽象，不引入 Vercel AI SDK 等封装库；语音服务商未定，不要自行选定（见 open-questions）。
9. **不提交秘密和隐私数据：** `.env*`（`.env.example` 除外）、API key、录音文件、真实简历都不进 git。
10. **迁移只追加：** 不修改已合并的迁移；删除列或数据的迁移需要组员确认。

## 5 工作流程

1. **分支：** 从最新 `main` 创建 `<type>/<任务编号>-<描述>`，如 `feat/M0-06-job-queue`。不要直接提交到 `main`。
2. **计划：** 改动跨越多个模块或超过约 10 个文件时，先列出计划（要改的文件和步骤），再开始写代码。
3. **实现：** 一次只做一个任务；不要顺手重构或格式化无关代码。
4. **测试：** 新行为必须有测试；修 bug 先写能复现的测试。`domain/` 纯函数、权限隔离、幂等和失败恢复是测试重点。
5. **验证：** 运行 `pnpm check`；涉及路由、配置、依赖或服务端/客户端边界时再运行 `pnpm build`。不要在检查失败时声称完成。
6. **文档：** 按下面的完成定义更新文档。
7. **提交：** Conventional Commits 英文提交信息，scope 用模块名，如 `feat(interview): enforce follow-up limit in state machine`。PR 按 `.github/pull_request_template.md` 填写。

## 6 完成定义（Definition of Done）

- [ ] `pnpm check` 通过（必要时 `pnpm build` 通过）
- [ ] 新行为有测试，测试不依赖真实外部服务
- [ ] 改了 schema → 生成迁移 + 更新 `docs/data-model.md`
- [ ] 新概念或枚举值 → 更新 `docs/glossary.md`
- [ ] 新环境变量 → 加到 `src/server/env.ts` 和 `.env.example`
- [ ] 架构、选型或需求解释变化 → 新增 ADR
- [ ] 在 `docs/roadmap.md` 勾选完成的任务；拆分或新增任务时同步写入
- [ ] PR 描述写明验证方式和遗留问题

## 7 什么时候停下来问组员

遇到以下情况，不要猜，先说明情况并给出选项：

- 需求与 `docs/background/` 或已接受的 ADR 冲突，或原文没有覆盖且会影响数据模型、实验或用户可见行为
- 涉及 [open-questions.md](docs/open-questions.md) 中未决的问题（服务商、预算、部署、账户流程等）
- 需要修改评测数据、标注、冻结清单，或任何会影响实验公平性的设置
- 需要删除数据的迁移、放宽权限检查或分层规则
- 任务依赖尚未完成，或任务描述与现有代码明显不符

小的实现选择（变量命名、组件拆分、内部函数签名）自行决定，在 PR 中说明即可。

## 8 编码约定

- **TypeScript：** 不用 `any`（用 `unknown` + zod 收窄）；类型从 zod schema 推导（`z.infer`）；使用具名导出，只有 Next.js 约定文件（page、layout、route 等）使用默认导出。
- **文件命名：** kebab-case（`skill-map.tsx`、`interview-state.ts`）；React 组件名 PascalCase；测试与源文件同目录，命名为 `*.test.ts(x)`。
- **命名：** 以 [glossary.md](docs/glossary.md) 为准；数据库列 snake_case 由 Drizzle 自动转换，TS 中一律 camelCase。
- **边界校验：** route handler、server action、模型输出、内容文件、评测数据都用 zod 校验。
- **语言：** 代码标识符、代码注释、提交信息用英文；界面文案用简体中文；文档用中文（技术术语保留英文）。
- **界面：** 遵守 [frontend.md](docs/frontend.md)：颜色、字号、圆角只用设计变量生成的类（写死颜色和 `dark:` 颜色类会被 lint 拦截）；基础组件用 shadcn/ui，图标用 lucide-react，业务状态用共享组件，不引入其他 UI 库。
- **README 是对外文档：** 只写使用者需要知道的内容（项目是什么、功能、怎么运行）。不写学号、姓名等个人信息，不写课程信息、内部任务编号、参考了哪些项目、研究设计等内部内容，这些放在 `docs/`。
- **TODO：** 必须带任务编号，如 `// TODO(M4-02): support chunk-level timestamps`。
- **Agent 不是工具循环：** 四个 Agent 是“提示词 + 输出 schema + 程序控制”的模型调用，不实现通用 Agent 运行时，不引入 Agent 框架（见 architecture.md 第 8 节）。
- **依赖：** 优先使用已有依赖；新增依赖在 PR 中说明理由，重要依赖需要 ADR。不要引入 OpenMAIC 的 `@openmaic/*` 包或它的 Agent/沙箱相关依赖。
- **Next.js 16：** 中间件文件叫 `proxy.ts`；`params` / `searchParams` 是 Promise；可使用全局类型 `PageProps<'/route'>`、`LayoutProps<'/route'>`。不确定时查本地文档，不要凭旧版本经验。

## 9 Next.js 版本提示（由 `next dev` 维护，勿删）

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
