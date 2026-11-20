# 岗位题库覆盖抽查

2026-11-20，M1-02 内容审核稿 `0.3.0`。这里比较公开材料中的提问和岗位 YAML 里已经存在的评价要点。每场面试的实际抽题、模型回答质量及市场出现频率需要另外测量。[全部参考题与评价要点](../content/role-coverage.md)

## 怎么数

- 两岗已声明的 47 个技能均有练习题引用该技能的评价要点。离线回归测试逐项检查这种关系，某个有效技能失去最后一条可用评价依据时，会列出它的 ID。外部面试范围的重合度另外按下表抽查。
- 按岗位查找现有评价要点。**直接**表示一个或多个要点合起来能判断原问题的核心要求。**部分**表示只能判断其中一部分。**缺少**表示只能找到相关名词，或该岗还没有可用要点。一个含多个要求的编号算一题。
- 扩充时已看过的材料单列作回查。另取两份未用于编题的候选人记录，对其中列出的技术提问逐项比对。个人经历、纯熟悉度提问和反问剔除。再单列一份检索方向的定向抽查，以便与偏 Agent 的场次比较。
- 这是对公开题意的人工可复核映射。下列编号沿用各作者列表，题意由本项目概括。候选人自述的公司和轮次未经招聘方确认。以下材料的用途限于内容审查。

## 两份完整面经与一次定向抽查

| 材料与范围 | 直接 | 部分 | 缺少 |
| --- | ---: | ---: | ---: |
| 后端 · KS 日常实习一面，技术清单内 18 题 | 3 | 5 | 10 |
| AI 应用 · 安软实习技术面，五组共 30 题 | 0 | 6 | 24 |
| AI 应用 · 小红书 Product Engineer 一面，项目深挖段前六个可迁移的技术问题 | 4 | 2 | 0 |

### 后端 · KS 实习面经

原文列了 20 个编号。第 13、20 项只问熟悉程度或个人使用习惯，其余 18 项都计入，包括 Java 专项。[候选人原文](https://www.nowcoder.com/feed/main/detail/71b59c024d8340408d9bed352cc41429)

| 档次 | 原文编号与题意 | 当前能评到哪里 |
| --- | --- | --- |
| 直接（3） | 9 I/O 多路复用，14 负载均衡，16 消息重复消费 | [就绪通知](../content/role-coverage.md#backend-q-mostly-idle)、[流量分配与验证](../content/role-coverage.md#backend-q-slow-workers)、[重复窗口与原子去重](../content/role-coverage.md#backend-q-redeem-message)各有题面和两项标准。 |
| 部分（3） | 6 传输协议与完整握手，7 MySQL 引擎、索引与 MVCC，11 多种缓存故障 | [TCP/UDP](../content/role-coverage.md#backend-q-two-streams)和[最后确认丢失](../content/role-coverage.md#backend-q-last-handshake)可查交付语义和握手尾段。[索引计划](../content/role-coverage.md#backend-q-slow-event-list)与[热点重建](../content/role-coverage.md#backend-q-hot-key-refresh)分别只覆盖组合问题的一部分。数据库隔离题的实现语境是 PostgreSQL。 |
| 部分（2） | 17 高峰期数据库 CPU 打满，18 跨服务突发超时 | [执行计划](../content/role-coverage.md#backend-q-slow-event-list)与[调用链](../content/role-coverage.md#backend-q-trace-order)能评估部分排查步骤，尚缺对资源争用、连接池和故障时间线的系统诊断标准。 |
| 缺少（10） | 1–5 Java 反射、HashMap、红黑树、两类收集器与 Full GC，8、10、12 Redis 执行机制、数据类型与持久化，15 队列产品比较，19 限流算法 | 目前的岗位目录优先通用后端。在这些专项上直接打分仍缺依据。 |

### AI 应用 · 安软实习面经

按原文小节编号。开头“项目与 AI 编程”去掉 1、2、4、8 四个纯经历问题，其余 5 个计入。“Agent 架构与记忆”9 个、“RAG 评测”6 个、“Redis 与 IO”5 个、“数据库优化”5 个全部计入。只检查 AI 应用岗位可用的规则。[候选人原文](https://www.nowcoder.com/feed/main/detail/40920533fad14136bff01c3928c7e953)

| 小节 | 直接 / 部分 / 缺少 | 对照说明 |
| --- | --- | --- |
| 项目与 AI 编程 | 0 / 2 / 3 | 第 5、6 项涉及选型取舍与编程助手偏离任务后的恢复，[质量与成本](../content/role-coverage.md#ai_app-q-slow-summary)、[上下文预算](../content/role-coverage.md#ai_app-q-small-context)可评其中一部分。第 3、7、9 项的 AI 编程边界、工程规则保留、自研框架取舍缺少对应要点。 |
| Agent 架构与记忆 | 0 / 1 / 8 | 第 4 项中的[工具参数校验](../content/role-coverage.md#ai_app-q-ambiguous-booking)有依据，工具注册与权限描述还缺标准。第 1–3 项的模型适配架构和第 5–9 项的长期记忆、淘汰及渐进式读取均缺少成套要点。 |
| RAG 评测 | 0 / 3 / 3 | 第 1、3、4 项可用[代表性样本与同条件对照](../content/role-coverage.md#ai_app-q-release-evaluation)、[检索指标定义](../content/role-coverage.md#ai_app-q-three-relevant)评到部分内容。样本构建、命中率可信度与过拟合诊断需要更多依据。第 2、5、6 项涉及标注来源、预训练污染及私有未见材料，现有要点没有直接处理这些要求。 |
| Redis 与 IO、数据库优化 | 0 / 0 / 10 | 这场 AI 岗还考了存储持久化、事件循环、慢 SQL 与拆库拆表。多个相关技能当前挂在后端岗位，AI 岗加载自己的配置时用不到。 |

### AI 应用 · 小红书 Product Engineer 检索段

选“AI 项目深挖”中前六个可由其他候选人回答的技术问题（第 2、4、5、6、7、8 项），跳过只问该项目用了哪些功能的条目。该段刻意聚焦 RAG，不能代表整场面试。[候选人原文](https://www.nowcoder.com/feed/main/detail/70ad5ead2f784676b0b399eab877d3d4)

| 档次 | 原文编号与题意 | 当前能评到哪里 |
| --- | --- | --- |
| 直接（4） | 4、5 向量和词项检索各适合哪些查询，7 评价检索效果，8 召回质量差时如何定位和改进 | [两路检索选择](../content/role-coverage.md#ai_app-q-codes-and-paraphrases)、[有标注的检索指标](../content/role-coverage.md#ai_app-q-three-relevant)和[定位证据缺失](../content/role-coverage.md#ai_app-q-retrieval-diagnosis)可核对选择理由、指标和诊断。第 4、5 项是同一考点的两次追问，按原文计两题。 |
| 部分（2） | 2 端到端 RAG 流程，6 向量和混合检索接口的实现 | [切块](../content/role-coverage.md#ai_app-q-manual-chunks)、[索引切换](../content/role-coverage.md#ai_app-q-replace-encoder)、[排名融合](../content/role-coverage.md#ai_app-q-codes-and-paraphrases)可评多个环节。完整链路的组织与检索 API 契约还没有专门要点。 |

## 已知材料的回查

| 已知范围 | 0.2.0 | 0.3.0 | 能力边界 |
| --- | --- | --- | --- |
| 字节数据平台部门一面，先前选取的六个通用后端主题 | 1 个主题有可评场景 | 6 个都有可评场景，其中 4 个直接、2 个部分 | 可直接对照传输语义、索引选择、进程与线程、页面置换。隔离题只比较两种 PostgreSQL 快照，多路复用题对比 poll 与 epoll，均未覆盖原问题列出的全部选择。原文另有语言和算法题。[面经](https://www.nowcoder.com/discuss/353157384388419584) |
| TextYess 岗位说明明确列出的四项 RAG 职责 | 1 个主题有可评场景 | 4 个主题都有可评场景 | [切块](../content/role-coverage.md#ai_app-q-manual-chunks)、[重排](../content/role-coverage.md#ai_app-q-rank-before-reading)、[上下文编排](../content/role-coverage.md#ai_app-q-small-context)、[嵌入表示](../content/role-coverage.md#ai_app-q-match-intent)各有独立题面。计数单位是工作职责，尚未测到现场答题表现。[招聘原文](https://engineering.textyess.com/careers/ai-engineer) |

下一轮内容优先级应结合目标岗位决定。从这些样本看，面向 Java 后端可继续补 JVM 与 Redis 内部机制，面向 Agent 应用可继续补长期记忆和评测集设计。扩充时保留本次记录，另取新材料衡量下一版。
