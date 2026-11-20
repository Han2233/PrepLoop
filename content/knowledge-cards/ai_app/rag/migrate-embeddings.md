---
id: card.ai_app.migrate-embeddings
version: 1
title: 更换嵌入模型时如何切换新旧索引
skills: [ai_app.rag.embedding-upgrade]
sourceTitle: "Azure AI Search · Embedding model migration best practices guide"
sourceUrl: https://learn.microsoft.com/en-us/azure/search/vector-search-how-to-migrate-embedding-models
sourceVersion: "Microsoft Learn · 2026-11-18 · 5b1db83a43"
retrievedAt: 2026-11-20
---

嵌入模型决定向量的表示空间。两个模型即使输出相同维数，向量也可能无法直接比较。用原文重新生成文档向量，并把新向量字段或索引与相容的查询编码器绑定，旧版本继续使用原来的配对。

迁移期间可并行填充新索引，捕获并补齐期间发生的新增、修改和删除。用同一批查询对比新旧检索结果，核对文档覆盖和过滤条件，再一起切换查询编码器与目标索引。保留可用的旧索引和配套查询配置，方便在发现回归时退回。
