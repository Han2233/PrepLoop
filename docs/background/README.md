# 项目背景资料（只读）

本目录保存小组在开发开始前确定的背景资料，是需求的**原始依据**。内容从小组原始资料搬入，只做了以下处理：文件名改为英文；`implementation-plan.md` 中指向 proposal 的相对链接改为 `proposal.md`；删去了 proposal 中的学号；未收录提交版 PDF（含学号，内容与 `proposal.md` 一致）。

**不要修改本目录的文件。** 需求变化、范围调整或对原文的不同解释，请写入 `docs/decisions/`（ADR），并在 ADR 中引用原文章节。

| 文件 | 原文件 | 内容 | 什么时候读 |
| --- | --- | --- | --- |
| [implementation-plan.md](implementation-plan.md) | `面试练习室_实现方案.md` | 第一版实现方案：范围、页面、Agent 分工、录音处理、复盘核验、数据、实验、开发顺序、验收 | **所有开发任务的首要需求来源** |
| [proposal.md](proposal.md) | `相关资料/PrepLoop_Proposal.md` | 已提交的英文 proposal（目标、方法、实验计划） | 理解研究问题和实验设计，写报告时 |
| [project-brief.md](project-brief.md) | `相关资料/项目简介.md` | 一页项目简介 | 快速了解产品 |
| [references.md](references.md) | `相关资料/参考论文.md` | proposal 引用的 5 篇论文 | 设计追问、复盘、教学时参考 |
| [course-requirements.md](course-requirements.md) | `相关资料/课程要求与公告.md` | COMP7607 proposal 阶段的课程要求 | 提交相关事务 |

## 与当前实现的关系

- 实现方案第 7 节的“开发对接位置”指向 OpenMAIC 的具体文件。小组已决定**新建项目、只参考 OpenMAIC**，见 [ADR-0001](../decisions/0001-greenfield-with-openmaic-reference.md) 与 [OpenMAIC 参考说明](../openmaic-reference.md)。
- 实现方案中的需求经整理后落在：[architecture.md](../architecture.md)（模块与流程）、[data-model.md](../data-model.md)（数据与不变量）、[evaluation-protocol.md](../evaluation-protocol.md)（实验约束）、[roadmap.md](../roadmap.md)（任务拆分）。若这些文档与本目录原文冲突，以原文为准，并提出修正。
