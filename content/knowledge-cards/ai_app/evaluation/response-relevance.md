---
id: card.ai_app.response-relevance
version: 1
title: 回答是否切题与事实是否有依据
skills: [ai_app.evaluation.groundedness]
sourceTitle: "Ragas · Response Relevancy"
sourceUrl: https://docs.ragas.io/en/v0.2.15/concepts/metrics/available_metrics/answer_relevance/
sourceVersion: "Ragas 0.2.15"
retrievedAt: 2026-11-20
---

回答相关性衡量回复是否直接、完整地回应了原问。用户只问办理时间，即使回答里的地址和电话都能查到出处，也可能偏离所问。核查时先明确问题要求哪类信息，再检查回复实际提供了什么。

Ragas 的 Response Relevancy 用回答反推若干问题，再比较这些问题与原问的语义相似程度。这个分数衡量的是答题方向。若回复给出了一个切题的办理时长，还要另外核对资料才能判断时长是否有依据。
