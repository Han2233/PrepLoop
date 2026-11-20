---
id: card.backend.deadlock-order
version: 1
title: 锁的获取顺序与死锁后的重试
skills: [backend.database.deadlocks]
sourceTitle: "PostgreSQL 17 · Explicit Locking / Deadlocks"
sourceUrl: https://www.postgresql.org/docs/17/explicit-locking.html#LOCKING-DEADLOCKS
sourceVersion: "PostgreSQL 17"
retrievedAt: 2026-11-20
---

一笔调拨先锁住甲行再等乙行，另一笔先锁住乙行再等甲行。两笔事务互相等待已有行锁，形成闭环。PostgreSQL 检测到死锁会中止其中一笔，让另一笔继续，业务代码不能预先指定哪笔会被选中。

所有调拨路径都按相同顺序锁行，例如按仓库 ID 从小到大获取两把行锁，可以消除这类反向等待。若数据库已因死锁中止事务，应从整笔调拨重新开始，重新读取状态并执行全部更新。
