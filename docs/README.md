# 文档索引

| 文档 | 内容 | 维护规则 |
| --- | --- | --- |
| [background/](background/README.md) | 需求原文：实现方案、proposal、项目简介、参考论文、课程要求 | 只读 |
| [architecture.md](architecture.md) | 系统组成、目录结构、分层与依赖方向、Agent 规范、关键流程、后台任务、存储、测试策略 | 结构性变化需 ADR |
| [data-model.md](data-model.md) | 实体与字段、通用约定、不变量 | 随 schema 改动同步更新 |
| [glossary.md](glossary.md) | 中英术语、代码命名、枚举取值 | 新概念先登记 |
| [frontend.md](frontend.md) | 前端风格、设计变量、业务状态样式、组件、布局、交互与文案 | 改设计变量时同步更新 |
| [roadmap.md](roadmap.md) | 里程碑、任务、依赖、验收标准 | 完成任务时勾选 |
| [deployment.md](deployment.md) | 单机 Docker Compose 部署、开通成员、备份与恢复 | 部署方式变化时同步更新 |
| [evaluation-protocol.md](evaluation-protocol.md) | 实验数据隔离、冻结、运行记录、指标计算规则 | 冻结后修改需 ADR |
| [open-questions.md](open-questions.md) | 需要组员决定的问题 | 决定后更新状态 |
| [decisions/](decisions/README.md) | 架构决策记录（ADR） | 只追加 |
| [openmaic-reference.md](openmaic-reference.md) | OpenMAIC 中的反例与不适用设计（默认不需要读） | — |

阅读顺序建议：新成员先看 [background/project-brief.md](background/project-brief.md) 和 [background/implementation-plan.md](background/implementation-plan.md)，再看 architecture → data-model → roadmap。
