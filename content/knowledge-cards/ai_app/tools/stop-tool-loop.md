---
id: card.ai_app.stop-tool-loop
version: 1
title: 连续调用同一工具时何时结束
skills: [ai_app.tools.stop-condition]
sourceTitle: "Anthropic · Building effective agents"
sourceUrl: https://www.anthropic.com/research/building-effective-agents#agents
sourceVersion: "Anthropic · 2024-12-19 发布"
retrievedAt: 2026-11-20
---

判断工具循环是否取得进展，要看外部返回的事实。例如查询任务状态时，可比较前后两次返回的状态与结果标识。重复发送相同参数、收到相同状态，仍然只获得了同一份信息。

程序可以按工具返回的完成状态结束任务，并为其余路径设定调用次数上限。若下一步需要用户补充信息，或达到上限仍无进展，就暂停并说明已确认的状态和待补的信息。这样可以区分已完成、待澄清和达到调用上限。
