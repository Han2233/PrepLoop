---
id: card.backend.transaction-snapshots
version: 1
title: 同一事务中的两次读取
skills: [backend.database.isolation]
sourceTitle: PostgreSQL 17 文档 · Transaction Isolation
sourceUrl: https://www.postgresql.org/docs/17/transaction-iso.html
sourceVersion: "17"
retrievedAt: 2026-11-20
---

在读已提交（Read Committed）下，每条普通 SELECT 开始时各自取得快照。其他事务若在两次查询之间提交，同一事务内两次读取同一范围就可能看到不同的记录。

在可重复读（Repeatable Read）下，事务沿用第一条非事务控制语句建立的快照。后续普通查询仍能看到本事务自己的写入，其他事务在该快照之后提交的变更对它不可见。

遇到并发更新引起的序列化失败时，应用应回滚并重试整个事务。重试时重新读取依赖的数据，再决定这次要执行的写入。
