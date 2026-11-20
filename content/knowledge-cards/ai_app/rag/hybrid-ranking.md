---
id: card.ai_app.hybrid-ranking
version: 1
title: 产品编号和同义问法怎样共用一份检索排名
skills: [ai_app.rag.hybrid]
sourceTitle: "Azure AI Search · Hybrid search using vectors and full-text search"
sourceUrl: https://learn.microsoft.com/en-us/azure/search/hybrid-search-overview#why-use-hybrid-search
sourceVersion: "Microsoft Learn · 2026-11-17 · 9f569454df"
retrievedAt: 2026-11-20
---

产品编号、专有名词或日期适合由关键词检索精确匹配。用户换一种说法描述同一症状时，向量检索可补充词面差异较大的相关段落。一个混合查询可以并行运行这两路检索，得到各自的候选排名。

关键词和向量返回的两份排名可以用倒数排名融合（RRF）合并。对同一文档分别按它在各路的名次计算贡献，再累加成一项融合分数。验证时把精确编号和同义问法分开，检查融合后各自需要的文档排在什么位置。
