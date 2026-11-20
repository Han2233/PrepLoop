---
id: card.backend.cache-aside-writes
version: 1
title: 更新价格时先写库还是先删缓存
skills: [backend.cache.invalidation]
sourceTitle: "Azure Architecture Center · Cache-Aside pattern"
sourceUrl: https://learn.microsoft.com/en-us/azure/architecture/patterns/cache-aside#example
sourceVersion: "Microsoft Learn · 2025-12-09 · cb69919fc6"
retrievedAt: 2026-11-20
---

旁路缓存（Cache-Aside）在更新价格时，先提交数据库写入，再删除对应缓存键。下次未命中时，读请求会回源并缓存新价格。写入提交到缓存删除之间，命中旧缓存的读请求仍可能看到旧价格。

先删缓存再写数据库时，另一个请求可能刚好在两步之间读价格。它遇到缓存未命中，从数据库读出旧价格，把旧值重新放进缓存。之后即使写库成功，只要这份缓存继续有效，后续请求仍可能读到旧价格。
