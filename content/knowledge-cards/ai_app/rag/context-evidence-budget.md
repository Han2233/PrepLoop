---
id: card.ai_app.context-evidence-budget
version: 1
title: 上下文有限时怎样取舍规则和例外
skills: [ai_app.rag.context-budget]
sourceTitle: "Anthropic · Effective context engineering for AI agents"
sourceUrl: https://www.anthropic.com/research/effective-context-engineering-for-ai-agents#the-anatomy-of-effective-context
sourceVersion: "Anthropic · 2025-09-29 发布"
retrievedAt: 2026-11-20
---

给模型的上下文有长度和注意力预算。可以先去掉重复段落，把会改变结论的一般规则、适用条件和例外一起保留，并记下各段的来源。若只留下简短结论而丢掉限制条件，模型就失去了区分两种情况的依据。

检验上下文编排时，可以固定问题、模型和证据文字，只调整关键例外在上下文里的位置。对照每次回答和引用，看它能否持续用上同一条例外。这个试验可以和增减段落的试验分开，分别观察顺序与信息缺失的影响。
