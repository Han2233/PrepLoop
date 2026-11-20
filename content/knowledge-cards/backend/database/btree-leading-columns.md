---
id: card.backend.btree-leading-columns
version: 1
title: 联合 B-tree 索引先缩小哪一段
skills: [backend.database.index-plan]
sourceTitle: "PostgreSQL 17 · Multicolumn Indexes"
sourceUrl: https://www.postgresql.org/docs/17/indexes-multicolumn.html
sourceVersion: "PostgreSQL 17"
retrievedAt: 2026-11-20
---

在 PostgreSQL 17 的多列 B-tree 索引上，连续前导列的等值条件先定位一段有序键。紧随其后的第一列如果有范围条件，可以继续缩小扫描区间。例如按门店筛选某周记录时，索引 `(store_id, occurred_at)` 让同一门店的时间区间连续。

在索引 `(store_id, occurred_at, kind)` 上，查询指定门店和日期范围时，末列 `kind` 仍可在索引中筛掉记录。需要扫过的索引区间主要由前两列决定。若只按日期检索，就要重新判断这个前导列顺序是否合适。
