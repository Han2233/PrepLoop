---
id: card.ai_app.judge-order
version: 1
title: 成对评分时怎样检查展示顺序的影响
skills: [ai_app.evaluation.judge-bias]
sourceTitle: "Google Cloud · Configure a judge model / Response flipping"
sourceUrl: https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/configure-judge-model#response-flipping
sourceVersion: "Google Cloud · 2026-11-20 修订"
retrievedAt: 2026-11-20
---

模型评委比较两份回答时，展示位置可能影响偏好。固定问题、评分规则和回答内容，并保留两份回答的真实身份。对同一对回答交换前后顺序再评一次，可检查胜者是否跟着位置改变。

Google 的成对评估支持在一部分调用中对调基线与候选的展示顺序。分析时把评委选择还原到真实回答身份，再汇总偏好。若要决定哪些维度可由模型代评，可另用已有人工判断核对一致性，对顺序敏感或分歧大的样本复核。
