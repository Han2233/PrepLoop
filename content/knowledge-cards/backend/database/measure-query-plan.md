---
id: card.backend.measure-query-plan
version: 1
title: 用执行计划验证索引改动
skills: [backend.database.index-plan]
sourceTitle: "PostgreSQL 17 · Using EXPLAIN"
sourceUrl: https://www.postgresql.org/docs/17/using-explain.html#USING-EXPLAIN-ANALYZE
sourceVersion: "PostgreSQL 17"
retrievedAt: 2026-11-20
---

PostgreSQL 的 `EXPLAIN ANALYZE` 会实际运行查询，逐节点给出估计行数、实际行数、耗时和执行次数。比较索引改动时，用相同过滤条件和有代表性的数据量，查看扫描节点读出了多少行、上层是否仍需排序，并记录总执行时间。

一个计划节点若被调用多次，`actual time` 和 `rows` 显示单次执行的平均值，`loops` 表示执行次数。分析嵌套循环时，将平均行数与次数一起看，能发现单次很快、累积却读了大量行的内层扫描。
