---
id: card.backend.atomic-commit
version: 1
title: 多步写入的提交边界
skills: [backend.database.transactions]
sourceTitle: "PostgreSQL 17 · Transactions"
sourceUrl: https://www.postgresql.org/docs/17/tutorial-transactions.html
sourceVersion: "PostgreSQL 17"
retrievedAt: 2026-11-20
---

在同一个 PostgreSQL 事务里登记库存转移时，把来源仓扣减、目标仓增加都放在 `BEGIN` 与 `COMMIT` 之间。提交前，其他事务看不到中间状态。成功提交后，两条写入作为一笔转移一起生效。

若某一步失败并回滚，`ROLLBACK` 会撤销这个事务先前做过的写入。若将两次更新分别作为独立语句提交，第一步已经生效，第二步失败就会留下只有来源仓扣减的结果。
