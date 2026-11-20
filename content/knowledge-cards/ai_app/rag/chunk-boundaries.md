---
id: card.ai_app.chunk-boundaries
version: 1
title: 给长文档切块时怎样保留适用条件
skills: [ai_app.rag.chunking]
sourceTitle: "Azure AI Search · Chunk large documents for RAG and vector search"
sourceUrl: https://learn.microsoft.com/en-us/azure/search/vector-search-how-to-chunk-documents#common-chunking-techniques
sourceVersion: "Microsoft Learn · 2026-11-17 · 9f569454df"
retrievedAt: 2026-11-20
---

按标题、段落或句子边界切块，可以让同一主题的内容一起进入向量表示。若一段列规则、下一段列例外，固定长度切在两者之间会让单块失去条件。可以保留标题并调整边界，或让相邻块有适量重叠。

验证切分方案时，用同一批问题分别检索新旧切块，检查本来跨边界的条件和例外是否能一并找回。重叠会增加要存储和检索的文本，多块重复同一句也会占用候选名额。块大小要同时考虑语义完整性和模型输入上限。
