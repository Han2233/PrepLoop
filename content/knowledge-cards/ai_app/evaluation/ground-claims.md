---
id: card.ai_app.ground-claims
version: 1
title: 把回答拆成可逐项核对的事实
skills: [ai_app.evaluation.groundedness]
sourceTitle: "Ragas · Faithfulness"
sourceUrl: https://docs.ragas.io/en/v0.2.15/concepts/metrics/available_metrics/faithfulness/#how-its-calculated
sourceVersion: "Ragas 0.2.15"
retrievedAt: 2026-11-20
---

Ragas 的 Faithfulness 衡量回答中的事实主张有多少能由给定上下文支持。先拆出可独立核对的主张，再逐条找依据。例如资料只给出取件时间，回答额外声称提供上门取件，就要分别核对时间和服务方式。

若回答有三条可判事实，其中两条被当前段落支持，按这项指标得到 2/3。缺少依据的那一条应记为当前上下文无法支持；要判断它在现实中是否正确，还需要查到适用资料。
