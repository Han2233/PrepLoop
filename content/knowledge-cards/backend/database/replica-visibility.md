---
id: card.backend.replica-visibility
version: 1
title: 主库提交与副本可读之间的间隔
skills: [backend.database.replication]
sourceTitle: "PostgreSQL 17 · Log-Shipping Standby Servers / Synchronous Replication"
sourceUrl: https://www.postgresql.org/docs/17/warm-standby.html#SYNCHRONOUS-REPLICATION
sourceVersion: "PostgreSQL 17"
retrievedAt: 2026-11-20
---

PostgreSQL 异步复制时，主库可以先确认提交，副本随后才收到并重放 WAL。用户改完昵称立即去副本查询，旧值可能在这段间隔内仍可见。将要求读到本人刚才写入的查询路由到主库，是一种应用侧取舍，会增加主库读负载。

使用同步复制并把 `synchronous_commit` 设为 `remote_apply` 时，提交会等参与确认的同步副本重放该事务。在这些副本上随后开始的普通查询可以看到此次变更。等待重放会拉长提交时间，任意其他异步副本仍可能落后。
