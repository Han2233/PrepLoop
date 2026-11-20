---
id: card.backend.serve-stale-on-refresh
version: 1
title: 热点内容过期时允许返回多久的旧值
skills: [backend.cache.hot-key]
sourceTitle: "Cloudflare Cache · Revalidation"
sourceUrl: https://developers.cloudflare.com/cache/concepts/revalidation/#stale-while-revalidate
sourceVersion: "Cloudflare Cache · 2026-09-29 修订"
retrievedAt: 2026-11-20
---

已有缓存副本且源站设置 `stale-while-revalidate` 时，Cloudflare 可在允许的陈旧窗口内先返回过期内容，并在后台向源站重新验证。更新完成前到达的请求也可得到旧副本。这适用于能接受短暂旧值的展示信息。

陈旧窗口是业务可以容忍的额外时间。若响应要求重新验证后才能使用，或没有可用的旧副本，就需要等源站结果。复核这套策略时，除了看回源次数，还应核对用户实际看到的内容年龄是否超出了允许范围。
