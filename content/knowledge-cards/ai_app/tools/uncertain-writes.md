---
id: card.ai_app.uncertain-writes
version: 1
title: 工具超时后如何确认写操作结果
skills: [ai_app.tools.side-effects]
sourceTitle: "Stripe Documentation · Advanced error handling"
sourceUrl: https://docs.stripe.com/error-low-level#errors-in-http
sourceVersion: "Stripe API v1 · 2026-11-20 查阅版"
retrievedAt: 2026-11-20
---

会产生副作用的工具超时时，客户端只知道自己没有收到结果，服务端可能已经执行。以 Stripe API v1 为例，在支持的重试窗口内用同一幂等键和相同参数重试。此时告诉用户“结果待确认”，避免重复创建同一笔业务。

Stripe API v1 可能对同一键再次返回原先的 500。应检索相关对象、查看请求记录或用 webhook 事件核对是否落账。只在拿到可对应到原操作的结果后报告成功或失败，超过安全重试窗口仍无法确认的操作需要保留待核对状态。
