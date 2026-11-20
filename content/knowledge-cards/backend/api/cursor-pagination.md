---
id: card.backend.cursor-pagination
version: 1
title: 用上一页的对象 ID 接着翻页
skills: [backend.api.pagination]
sourceTitle: "Stripe API Reference · Pagination"
sourceUrl: https://docs.stripe.com/api/pagination
sourceVersion: "Stripe API v1 列表端点 · 2026-11-20 查阅版"
retrievedAt: 2026-11-20
---

Stripe API v1 的列表按创建时间倒序返回。读取下一页时，把本页最后一个对象的 ID 作为 `starting_after` 传回，服务由该对象之后继续列出结果。`has_more` 表示当前边界之后是否还有数据。

Stripe API v1 的 `ending_before` 用于朝另一方向读取，`starting_after` 和 `ending_before` 在一次请求中互斥。游标指向一个具体对象。持续变化的列表若还要求完整导出某一时刻的数据，需另外约定快照或截止边界。
