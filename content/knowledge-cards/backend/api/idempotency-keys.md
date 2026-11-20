---
id: card.backend.idempotency-keys
version: 1
title: 响应丢失后重试同一笔写请求
skills: [backend.api.idempotency]
sourceTitle: "Stripe API Reference · Idempotent requests"
sourceUrl: https://docs.stripe.com/api/idempotent_requests
sourceVersion: "Stripe API v1 · 2026-11-20 查阅版"
retrievedAt: 2026-11-20
---

Stripe API v1 的写接口把幂等键绑定到一次业务操作。客户端提交后若连接断开，再次发送同样的参数并沿用原来的幂等键。端点开始执行后，服务会保存第一次请求的状态码和响应体，重试可以取回同一结果。

Stripe API v1 会检查同一幂等键的请求参数是否一致。结果保留期间，已保存的 500 响应也会原样返回。键在至少 24 小时后可能被清理，清理后再次使用会按新请求处理。实现重试前应核对目标接口的保留期限。
