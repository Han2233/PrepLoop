---
id: card.backend.stable-page-order
version: 1
title: 分页边界需要唯一的排序
skills: [backend.api.pagination]
sourceTitle: "PostgreSQL 17 · LIMIT and OFFSET"
sourceUrl: https://www.postgresql.org/docs/17/queries-limit.html
sourceVersion: "PostgreSQL 17"
retrievedAt: 2026-11-20
---

PostgreSQL 在执行 `LIMIT` 和 `OFFSET` 前需要明确且唯一的结果顺序。仅按创建时间排序时，同一时间的两行可以互换位置。再加入唯一 ID 作为第二排序键，就能确定这一时刻的末行和下一行。

即使指定了唯一排序，分页之间插入一条排在最前面的记录，也会改变已有记录的行号。下一页继续跳过相同数量的行时，上一页末行可能再次出现。很大的 `OFFSET` 还要求服务器计算并跳过前面的行。
