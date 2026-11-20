---
id: card.ai_app.release-regression
version: 1
title: 在同一批任务上比较两个版本
skills: [ai_app.evaluation.regression]
sourceTitle: "Anthropic · Demystifying evals for AI agents"
sourceUrl: https://www.anthropic.com/research/demystifying-evals-for-ai-agents#capability-vs-regression-evals
sourceVersion: "Anthropic · 2026-01-09 发布"
retrievedAt: 2026-11-20
---

回归评估关注更换提示词或模型后，原来能办好的事是否仍然办好。使用同一批有代表性的输入，对两个版本采用相同的评分标准。保留常见请求、历史失败和易混边界，并记录每种情形的结果。

发布前先明确任务的可观察结果，例如用户要求取消的预约是否真的进入已取消状态。按场景查看失败样本，关键流程的回退即使被其他题目的提升抵消，也值得单独判断。评分器本身可以用已由人工判定的样本校准。
