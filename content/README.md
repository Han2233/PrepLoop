# content/：岗位配置与知识卡片

运行时只读的业务内容。在项目根目录运行 `pnpm content:check`，即可查看每个岗位的版本、技能数、主问题数和评价要点数。该命令也由 `pnpm check` 和 CI 执行。

## 目录

```
content/
  roles/
    backend/
      role.yaml        岗位信息、version、技能目录、课程要求、追问规则
      questions.yaml   问题模板（引用技能和评价要点）
      rubric.yaml      评价要点（带 rubricVersion）
    ai_app/
      ...
  knowledge-cards/
    backend/<area>/<card-slug>.md
    ai_app/<area>/<card-slug>.md
```

## ID 规则

- 技能：`<roleId>.<area>.<topic>`，如 `backend.cache.invalidation`、`ai_app.rag.retrieval`。
- 评价要点：`<skillId>.<point>`，如 `backend.cache.invalidation.consistency`。
- 问题模板：`<roleId>.q.<slug>`。
- 卡片：`card.<roleId>.<slug>`；段落 ID 由程序生成：`<cardId>#p<n>`。
- ID 一经被面试、复盘或评测引用就不能改名；废弃时标记 `deprecated: true`。

## 读一份岗位配置

| 岗位 | 技能、追问与短课要求 | 主问题 | 评价要点 |
| --- | --- | --- | --- |
| 后端开发 | [缓存失效](roles/backend/role.yaml) | [商品资料更新](roles/backend/questions.yaml) | [读写顺序与旧值](roles/backend/rubric.yaml) |
| AI 应用开发 | [检索结果诊断](roles/ai_app/role.yaml) | [排查错误答案](roles/ai_app/questions.yaml) | [证据与错误归因](roles/ai_app/rubric.yaml) |

这两份是格式示例，每个岗位各有一个主问题。以缓存失效为例，`backend.q.cache-invalidation` 引用技能 `backend.cache.invalidation`。其中一个评价要点 `backend.cache.invalidation.stale-read` 指向同一技能，要求回答举出一次可能读到旧值的时序。

| 文件 | 字段和含义 |
| --- | --- |
| `role.yaml` | `roleId` 与目录同名。`name` 是岗位名称。`skills` 按 `areaId`、`title` 分组，每组的 `topics` 列出 `skillId` 和标题。`followUpPolicy.rules` 用 `when` 和 `ask` 描述什么情况下可以追问什么。`maxFollowUps` 是每个主问题的追问上限，省略时为 2，设为 0 可关闭追问。`lessonRequirements` 列出短课要求。 |
| `questions.yaml` | `questionTemplates` 的每项包含 `questionTemplateId`、`prompt`、`skillIds` 和 `criterionIds`。每个主问题至少引用一项技能和一个评价要点。 |
| `rubric.yaml` | `criteria` 的每项包含 `criterionId`、`skillId` 和 `description`。描述应指出能在回答中观察到什么。 |

技能、问题模板和评价要点使用唯一 ID。引用必须存在，每个问题引用的要点都应属于该题列出的技能。校验失败时命令以非零状态退出，并显示文件和出错位置，例如 `backend/questions.yaml.questionTemplates[0].criterionIds[0]`。

增加岗位时，在 `roles/` 下添加以小写岗位 ID 命名的目录和上述三份 YAML。服务端从项目根目录调用 `loadRoleConfig(roleId)`，首次读取时校验该岗位的所有文件。成功后按岗位缓存，每次返回独立副本。读取失败后可以修正文件并重试。修改已加载的内容后，重新运行校验命令或重启常驻进程以读取新版本。

## 版本

- `role.yaml.version` 标识整个岗位配置，业务记录中的 `roleConfigVersion` 取此值。三份文件中任一份的内容变更时，提升这个总版本。
- 变更题目时，同时提升 `questions.yaml.version`，加载后可从 `questionsVersion` 读取。变更评价要点时，同时提升 `rubric.yaml.rubricVersion`。三种版本均用非空字符串，如 `'0.1.0'`。
- 修改卡片正文时提升卡片 `version`。

## 知识卡片示例

知识卡片将在 M1-03 按技能标签接入检索。以下为预期格式。

```markdown
---
id: card.backend.cache-aside
version: 1
title: Cache-Aside 模式与缓存失效
skills: [backend.cache.invalidation, backend.cache.patterns]
sourceTitle: Redis documentation — Caching patterns
sourceUrl: https://redis.io/...
sourceVersion: "accessed 2026-11-20"
retrievedAt: 2026-11-20
---

段落之间空一行。每个段落应能独立作为判断依据被引用。
```
