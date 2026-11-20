---
id: card.backend.read-snapshots
version: 1
title: 两次普通查询会读到哪个快照
skills: [backend.database.isolation]
sourceTitle: "PostgreSQL 17 · Transaction Isolation"
sourceUrl: https://www.postgresql.org/docs/17/transaction-iso.html
sourceVersion: "PostgreSQL 17"
retrievedAt: 2026-11-20
---

PostgreSQL 的读已提交隔离级别为每条普通 `SELECT` 单独取得快照。两个查询在同一事务里，若另一事务在中间提交了新行，第二次按相同条件计数就可能增加。

在 PostgreSQL 的可重复读级别，快照从事务中第一条非事务控制语句开始沿用。其他事务随后提交的记录不会进入这份快照。本事务自己的更新仍然可见，所以解释两次计数是否相同时，也要看本事务是否改过匹配的数据。
