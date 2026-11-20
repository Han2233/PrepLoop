---
id: card.backend.collapse-cold-reads
version: 1
title: 同一个缓存键同时未命中时谁去回源
skills: [backend.cache.hot-key]
sourceTitle: "Cloudflare Cache · Default cache behavior / Request collapsing"
sourceUrl: https://developers.cloudflare.com/cache/concepts/default-cache-behavior/#request-collapsing
sourceVersion: "Cloudflare Cache · 2026-09-14 修订"
retrievedAt: 2026-11-20
---

Cloudflare 在同一数据中心收到同一资源的多个并发请求时，若缓存未命中，会用该资源的缓存锁合并回源。第一个请求取回内容，其他请求等待同一结果。冷缓存中没有旧副本可返回，回源变慢也会延长等待请求的响应时间。

估算热点键带来的数据库或源站流量时，要先划定合并请求的范围。Cloudflare 描述的是每个数据中心各自对同一资源合并。多个地点各有一次首次未命中时，源站仍可能同时收到多次请求。
