---
id: card.ai_app.top-k-metrics
version: 1
title: 前 K 条结果中的精确率和召回率
skills: [ai_app.evaluation.retrieval-metrics]
sourceTitle: "Elasticsearch Guide 8.19 · Ranking evaluation API"
sourceUrl: https://www.elastic.co/guide/en/elasticsearch/reference/8.19/search-rank-eval.html#_available_evaluation_metrics
sourceVersion: "Elasticsearch 8.19"
retrievedAt: 2026-11-20
---

若前 K 条取满且都有相关性判定，Precision@K 是其中相关条数除以 K，Recall@K 是其中相关条数除以该查询全部已知相关条数。例如已标出五段相关资料，前四段命中三段，则精确率为 3/4，召回率为 3/5。

在同一份相关性标注上增大 K，将原排名延长时，新增无关段落可能拉低精确率，已找回的相关段落仍计入召回率。比较截断位置时，记录多找回了哪些相关段落，也记录多交给下游处理的段落数。
