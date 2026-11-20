---
id: card.ai_app.rerank-candidates
version: 1
title: 重排改变候选顺序，也增加逐对打分的开销
skills: [ai_app.rag.rerank]
sourceTitle: "Sentence Transformers · Retrieve & Re-Rank"
sourceUrl: https://github.com/huggingface/sentence-transformers/blob/dfcbbd93056c6292ee6a245c0740683a270df0b1/examples/sentence_transformer/applications/retrieve_rerank/README.md
sourceVersion: "Sentence Transformers 5.1.2"
retrievedAt: 2026-11-20
---

二阶段检索先用较快的检索器找出候选，再由交叉编码器（Cross-Encoder）一起读取问题与每个候选段落，逐对给出相关性分数。重排只能调整收到的候选。正确资料若在第一阶段就落选，调高重排分数也无法把它找回。

候选数量越大，交叉编码器需要处理的问题与段落组合越多。选取候选上限时，可对同一批实际问题比较重排前后首屏有多少相关段落，同时测量请求延迟。若目标从未进入候选，应先回查第一阶段。
