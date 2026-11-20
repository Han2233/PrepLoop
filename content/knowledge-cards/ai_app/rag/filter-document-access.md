---
id: card.ai_app.filter-document-access
version: 1
title: 用已验证的用户权限限定检索范围
skills: [ai_app.rag.access-scope]
sourceTitle: "Azure AI Search · Security filters for trimming results"
sourceUrl: https://learn.microsoft.com/en-us/azure/search/search-security-trimming-for-azure-search#about-the-security-filter-pattern
sourceVersion: "Microsoft Learn · 2026-11-17 · 9f569454df"
retrievedAt: 2026-11-20
---

应用可以在每份索引文档上保存允许访问的用户或群组标识。检索时从已认证会话取得调用者身份与可信群组，在查询中加入权限过滤条件，只把匹配的资料交给后续排序和生成。文档的权限数据也要来自受信任的授权来源。

验收知识库权限时，可让权限不同的两个测试账户用完全相同的问题查询，并核对返回段落和最终引用中出现的文档 ID。某账户没有匹配授权的资料时，其上下文应为空或只含其他获准资料。
