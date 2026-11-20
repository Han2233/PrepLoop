---
id: card.ai_app.rewrite-identifiers
version: 1
title: 改写检索问题时怎样保留型号与限定
skills: [ai_app.rag.query-rewrite]
sourceTitle: "Azure AI Search · Rewrite queries with semantic ranker (preview)"
sourceUrl: https://learn.microsoft.com/en-us/azure/search/semantic-how-to-query-rewrite
sourceVersion: "Microsoft Learn · 2026-11-19 · 2a4626a651"
retrievedAt: 2026-11-20
---

查询改写可以补充同义表达、纠正拼写，再让原问和改写共同参与检索。多轮问题中，历史消息若已给出型号，可以把型号补回当前查询；若“上一版”究竟是哪一版仍不清楚，应保留这个疑点并请求澄清。

自动改写可能遗漏产品编号等需要精确匹配的词。核查时并列保存原问、改写和两边返回的资料，检查型号、版本与其他限定是否保留。增加的段落若属于另一型号，即使词面更相似，也不能作为本题的支持材料。
