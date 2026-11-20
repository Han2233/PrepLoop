---
id: card.ai_app.trace-rag-evidence
version: 1
title: 沿着检索结果定位回答缺了哪条依据
skills: [ai_app.rag.retrieval]
sourceTitle: "Microsoft Foundry · Retrieval-Augmented Generation (RAG) evaluators"
sourceUrl: https://learn.microsoft.com/en-us/azure/foundry/concepts/evaluation-evaluators/rag-evaluators
sourceVersion: "Microsoft Learn · 2026-08-26 · b8a1b05895"
retrievedAt: 2026-11-20
---

诊断 RAG 回答时，保留用户原问、检索返回的段落，以及实际交给生成器的上下文。先检查知识库是否有能回答问题的资料，再看它是否进入候选和最终上下文。例如原文有一条例外，候选里有而上下文里没有，就应检查后续筛选或截断。

检索相关性衡量返回材料能否帮助回答原问，生成结果还要分别核对是否答到了问题、各项事实能否由上下文支持。相关条款已经交给模型而回复漏掉条件时，应沿生成环节排查。人工判断过的相关段落还能用来比较不同检索配置。
