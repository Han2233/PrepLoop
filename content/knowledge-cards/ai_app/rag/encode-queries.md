---
id: card.ai_app.encode-queries
version: 1
title: 为短问题和长段落选择相容的向量表示
skills: [ai_app.rag.embedding-fit]
sourceTitle: "Sentence Transformers · Semantic Search"
sourceUrl: https://github.com/huggingface/sentence-transformers/blob/dfcbbd93056c6292ee6a245c0740683a270df0b1/examples/sentence_transformer/applications/semantic-search/README.md
sourceVersion: "Sentence Transformers 5.1.2"
retrievedAt: 2026-11-20
---

用短问题检索较长的说明段落属于非对称语义检索。在 Sentence Transformers 中，可以用同一个检索模型的 `encode_query` 编码问题、`encode_document` 编码段落，再按模型适用的相似度排序。这样即使提问与说明使用不同词语，也有机会找到相关段落。

评估语义检索时可以配对试问。例如资料写“关闭提醒”，测一个同义说法，再加入词面相近但意思相反的“开启提醒”。记录目标段落与干扰段落各排第几位，就能检验眼前这个编码模型是否分清了两种意图。
