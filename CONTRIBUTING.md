# 协作指南（组员阅读）

本项目主要由 Codex 编写代码，组员负责**拆任务、派任务、审核和提供内容**。AGENTS.md 是写给 Codex 的规则；本文是写给组员的流程。

## 1 分工模型

| 角色 | 负责 |
| --- | --- |
| 任务负责人（组员） | 在 roadmap 领取任务，给 Codex 派任务，检查结果，开 PR |
| 审核者（另一位组员） | 按第 4 节清单审核 PR |
| Codex | 按 AGENTS.md 实现、测试、更新文档 |
| 内容负责人（组员） | 岗位配置、知识卡片、评测案例、标注、隐藏事实——这些必须由人编写或定稿 |

领取任务：在 `docs/roadmap.md` 对应任务后写 `@名字`，单独提交或在首个 PR 中一起提交。

## 2 给 Codex 派任务

从仓库根目录启动 Codex，让它能自动读取 AGENTS.md。推荐的任务描述模板：

```text
完成 roadmap 任务 M0-06（后台任务框架）。
先阅读 AGENTS.md、docs/roadmap.md 中该任务的内容与验收标准，以及相关的 docs 和目录 AGENTS.md。
开始写代码前列出计划。完成后运行 pnpm check（必要时 pnpm build），
按 .github/pull_request_template.md 总结改动、验证方式和遗留问题。
```

技巧：

- **一次一个任务。** 任务太大时，先让 Codex 提出拆分方案，写进 roadmap，再逐个完成。
- **给出验收方式。** 如果 roadmap 的验收不够具体，在任务描述里补充（例如“需要一个测试证明两个 worker 不会认领同一任务”）。
- **让它先读后写。** 改已有模块时，要求它先总结现有实现再修改。
- **反复出现的错误要沉淀成规则。** 如果 Codex 多次犯同一类错误，把规则补进 AGENTS.md 或目录 AGENTS.md（保持简洁，根 AGENTS.md 控制在 32 KiB 以内）。
- **Codex 云端环境：** setup 脚本只需 `pnpm install`。单元测试不需要数据库和 API key（使用 fake 适配器）。

## 3 分支、提交与合并

- 分支：`<type>/<任务编号>-<描述>`，type 取 `feat` / `fix` / `refactor` / `docs` / `test` / `chore`。
- 提交信息：Conventional Commits，英文，例如 `feat(review): validate evidence spans against utterances`。
- PR：一个任务一个 PR；CI（`pnpm check` + `pnpm build`）必须通过；至少一位组员审核；使用 squash merge。
- 建议在 GitHub 上开启 main 分支保护（见 open-questions Q8）。

### 常见冲突的处理

- **迁移冲突：** 两个 PR 同时生成迁移时，后合并的一方先 rebase 到最新 main，删除自己生成的迁移文件（及 `drizzle/meta` 中对应的变更），重新运行 `pnpm db:generate`。不要手动合并迁移 journal。
- **roadmap.md 冲突：** 通常只是勾选框，保留双方的勾选即可。
- **pnpm-lock.yaml 冲突：** 接受 main 的版本后重新运行 `pnpm install`。

## 4 审核清单

审核 Codex 的 PR 时重点看：

- [ ] 做的是不是任务要求的事，有没有夹带无关改动
- [ ] 红线（AGENTS.md 第 4 节）：`ownerId` 隔离、评测隔离、版本只追加、不伪造证据和时间戳、模型输出经过校验
- [ ] 测试是否真的验证了行为（而不只是让覆盖率好看），失败路径和隔离有没有测
- [ ] 有没有为了通过 lint/类型检查而写 `eslint-disable`、`as any`、`@ts-ignore`
- [ ] 文档是否同步更新（data-model、glossary、env、ADR、roadmap）
- [ ] 界面改动：亲自运行 `pnpm dev` 点一遍
- [ ] 提示词改动：版本号是否提升；示例是否只来自 `content/` 或开发集
- [ ] 新依赖是否必要

## 5 内容与评测数据

- 岗位配置、知识卡片：Codex 可以起草，PR 标题加 `[content-draft]`，由内容负责人核对来源后合并。
- 评测案例、标注、隐藏事实：由组员人工编写，Codex 只写 schema 和工具。两位标注者独立标注，各自提交到 `eval/data/annotations/raw/<名字>/`。
- 正式实验前按 docs/evaluation-protocol.md 第 5 节冻结配置，冻结后的任何修改都需要 ADR。

## 6 修改规则本身

- 修改 AGENTS.md、目录 AGENTS.md、ESLint 分层规则：需要在 PR 中说明原因，至少一位组员同意。
- 修改架构约定或数据模型不变量：需要 ADR。
- `docs/background/` 是原始需求，不修改。
