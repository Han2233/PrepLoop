# content/：岗位配置与知识卡片

运行时只读的业务内容。应用启动后由 `src/server/content/` 加载并经 zod 校验，`pnpm content:check`（M1-01 添加）在 CI 中校验全部文件。

> 格式由 M1-01（岗位配置）和 M1-03（知识卡片）最终确定；下面是约定的方向，实现时如有调整，同步更新本文件。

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

## 版本

- 修改岗位配置、问题模板或评价要点的内容时，提升对应文件的 `version`。每场面试和每份复盘都记录所用版本，旧反馈因此可以追溯。
- 修改卡片正文时提升卡片 `version`。

## 知识卡片示例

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
