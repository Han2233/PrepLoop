---
id: card.ai_app.required-tool-arguments
version: 1
title: 工具缺少必填参数时如何追问
skills: [ai_app.tools.arguments]
sourceTitle: "Amazon Bedrock User Guide · Define function details for your agent’s action groups"
sourceUrl: https://docs.aws.amazon.com/bedrock/latest/userguide/agents-action-function.html
sourceVersion: "Amazon Bedrock User Guide · 2026-11-20 查阅版"
retrievedAt: 2026-11-20
---

工具声明需要说明每个参数的意义、数据类型，以及是否必填。若一次预订需要明确日期，而用户只提出了预订意图，就先询问日期。给执行程序的字段应来自已知信息，示例日期只用于解释格式。

模型提出工具调用后，应用在执行前核对参数名称、类型、必填项和实际业务约束。例如数量虽然是整数，预订仍可能要求它大于零。确认所需条件都满足后再执行，并把工具实际返回的结果用于后续答复。
