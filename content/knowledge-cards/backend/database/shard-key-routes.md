---
id: card.backend.shard-key-routes
version: 1
title: 分片键同时决定写入分布与查询路径
skills: [backend.database.shard-key]
sourceTitle: "MongoDB Manual 8.0 · Choose a Shard Key"
sourceUrl: https://www.mongodb.com/docs/v8.0/core/sharding-choose-a-shard-key/
sourceVersion: "MongoDB 8.0"
retrievedAt: 2026-11-20
---

MongoDB 8.0 采用范围分片时，持续递增的时间戳会把新写入推向包含最大键值的区间。评估候选分片键要同时看不同值的数量、常见值的频率以及值是否单调增长。即使设备 ID 很多，单一热门设备也可能占大部分写流量。

以散列设备 ID 为分片键时，给出某个设备 ID 的等值查询能定向到持有相应区间的分片，再筛选时间范围。只给时间范围则缺少这个路由条件，可能要向全部分片发出查询。因此要分别检查写入最热的位置和常见查询覆盖的分片数。
