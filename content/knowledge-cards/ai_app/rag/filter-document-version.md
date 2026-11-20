---
id: card.ai_app.filter-document-version
version: 1
title: 两版条款冲突时如何取到适用版本
skills: [ai_app.rag.document-version]
sourceTitle: "Azure AI Search · Filters for keyword search"
sourceUrl: https://learn.microsoft.com/en-us/azure/search/search-filters#how-filters-are-executed
sourceVersion: "Microsoft Learn · 2026-11-17 · 9f569454df"
retrievedAt: 2026-11-20
---

检索有版本的文档时，可以把生效时间、失效时间和适用产品存成可过滤字段。例如按发生日期先排除尚未生效或已经失效的条款，再对余下材料做相关性排序。旧版与新版措辞相似时，时间条件决定哪版有资格进入候选。

日期、版本或适用产品缺失时，应标明还缺哪个限定。过滤没有返回资料，可能是当前范围确无文档，也可能是元数据缺漏。生成答案前回到候选段落核对生效范围，并保留文档版本，便于复查。
