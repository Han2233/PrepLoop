# 两个岗位的面试考点与出处

`0.3.0` 已于 2026-11-20 通过内容审核。后端开发 25 道，AI 应用开发 22 道。每道题附两项可从口头回答中观察的评价要点，以及选题出处和技术依据。

[后端开发](#后端开发) · [AI 应用开发](#ai-应用开发) · [外部面经覆盖抽查与缺口](../docs/role-coverage-audit.md)

## 题目从哪里来

- **授权改编的题库。** 在原有 17 道练习基础上新增 30 道，其中 22 道改编自两个 MIT 题库。后端选了 8 道，AI 工程选了 14 道。每道改编题都链接到上游固定版本的具体题目行。PrepLoop 重写了中文场景和评价要点。随内容分发两份原始许可及版权声明。[后端原库](https://github.com/alitalhacoban/backend-interview-questions-2026/tree/3fd256cb5aeaf6871e5d8e78339e9108aeaedfda) · [后端许可](licenses/backend-interview-questions-MIT.txt) · [AI 原库](https://github.com/ananttripathi/AI-Engineering-Interview-Guide/tree/153f48c4bb3d8488ecd26d70043e173debabeaa4) · [AI 许可](licenses/ai-engineering-interview-guide-MIT.txt)
- **小林 coding。** 精选 8 篇网络、操作系统和 MySQL 文章，为 9 道题提供考点，其中 2 道同时改编自后端 MIT 题库。独立编写的练习包括用访问序列比较页面淘汰策略、用少数活跃连接解释 I/O 多路复用。保留文章链接，正文、插图与标准答案由原站提供。[I/O 多路复用](https://xiaolincoding.com/os/8_network_system/selete_poll_epoll.html) · [页面置换](https://xiaolincoding.com/os/5_schedule/schedule.html)
- **招聘材料与面经。** 一道新增题依据 Veeam 招聘指南对负载均衡的要求编写。原有练习中，PicPay 和 Jaseci Labs 发布的招聘作业可核对公司公开要求，候选人自述记录作者的一场经历，JD 反映岗位职责。公司归属只描述材料出处。[Veeam 招聘指南](https://careers.veeam.com/en/Backend-Developer-Interview-Guide) · [PicPay 原题](https://github.com/PicPay/picpay-desafio-backend/blob/eb9728ab143402d1918d2db4917b0514539c0018/readme.md) · [Jaseci Labs 原题](https://github.com/jaseci-labs/take-home-ai-engineer/blob/c88bc2befc15a4891d5706b03cc0bbb85753a8f1/README.md)

## 面试时如何使用

面试官可以根据岗位职责、JD、简历或上一轮回答独立提出主问题和追问，包括简历没有涉及的工作场景。模板提供可选的考点和有出处的评价依据。自主生成的问题可以没有模板 ID。复盘时，有足够依据的部分才能形成技术判断。面试官接入安排在 M2-04。[面试官出题约定](../docs/decisions/0006-interview-question-generation.md)

对自己列出的 47 个技能，目前每项都有题和评价依据。两份不同方向的 AI 面经呈现出很不一样的缺口，审查题目时可以同时看抽查的样本范围、逐条对应与待补内容。[覆盖抽查](../docs/role-coverage-audit.md)

## 后端开发

[岗位配置](roles/backend/role.yaml) · [全部题面](roles/backend/questions.yaml) · [逐条评价要点](roles/backend/rubric.yaml)

### 数据库

<a id="backend-q-slow-event-list"></a>
<details>
<summary>慢查询与联合索引</summary>

故障记录按门店和时间范围查询，最近的排在前面。表变大后第一页也很慢。你会如何选索引，又怎样判断这个改动真的有效？

- 回答把门店等值条件、时间范围或排序需求对应到所选索引的列顺序。 [PostgreSQL 17 · Multicolumn Indexes](https://www.postgresql.org/docs/17/indexes-multicolumn.html)
- 回答用有代表性的数据比较改动前后的执行计划，并指出能验证猜想的一项实测指标，如扫描行数或实际耗时。 [PostgreSQL 17 · Using EXPLAIN](https://www.postgresql.org/docs/17/using-explain.html)

选题出处见 [牛客 · 作者回忆美团后端一面，联合索引与并发更新](https://www.nowcoder.com/discuss/603340156334080000)。

</details>

<a id="backend-q-credit-transfer"></a>
<details>
<summary>多步写入与回滚</summary>

两个积分账户在同一数据库中。用户转出积分，扣减已执行，增加积分时连接断开。你会怎样组织写入？恢复后，账户里允许出现哪些结果？

- 回答把扣减和增加放在同一事务内，并说明何时提交这笔转移。 [PostgreSQL 17 · Transactions](https://www.postgresql.org/docs/17/tutorial-transactions.html)
- 回答说明确认完成后两个账户的变化应同时生效，确认终止后两边应回到原值。 [PostgreSQL 17 · Transactions](https://www.postgresql.org/docs/17/tutorial-transactions.html)

选题出处见 [PicPay 后端招聘作业 · 转账与通知](https://github.com/PicPay/picpay-desafio-backend/blob/eb9728ab143402d1918d2db4917b0514539c0018/readme.md)。

</details>

<a id="backend-q-repeat-query"></a>
<details>
<summary>两次读取与事务隔离</summary>

订单事务先查一次待发货总数，另一事务插入一单并提交，前者随后再次执行相同的普通查询。PostgreSQL 的读已提交和可重复读分别可能返回什么？为什么？

- 说明读已提交会在每条语句开始时取得快照，因此第二次查询可能看见新提交的订单。 [PostgreSQL 17 · Transaction Isolation](https://www.postgresql.org/docs/17/transaction-iso.html)
- 指出可重复读在同一事务中沿用首次查询建立的快照，并据此判断本例两次计数相同。 [PostgreSQL 17 · Transaction Isolation](https://www.postgresql.org/docs/17/transaction-iso.html)

选题出处见 [MIT 题库 · 两次读取与隔离异常](https://github.com/alitalhacoban/backend-interview-questions-2026/blob/3fd256cb5aeaf6871e5d8e78339e9108aeaedfda/docs/dbms/_partials/06-concurrency-control-and-isolation-questions.mdx#L1-L2) · [小林 coding · 事务隔离级别的实现](https://xiaolincoding.com/mysql/transaction/mvcc.html)。

</details>

<a id="backend-q-opposite-locks"></a>
<details>
<summary>行锁与死锁恢复</summary>

两笔调拨分别先锁仓库甲、乙的库存行，然后都要更新另一行。监控显示其中一笔事务被数据库中止。这是怎么发生的？你会怎样修改调拨流程？

- 按两笔事务各自持有和等待的行锁，画出或说清循环等待。 [PostgreSQL 17 · 行锁与死锁](https://www.postgresql.org/docs/17/explicit-locking.html)
- 说明按稳定顺序获取两行锁能够避免这个循环，并说明被中止的这笔调拨需要从事务起点重试。 [PostgreSQL 17 · 行锁与死锁](https://www.postgresql.org/docs/17/explicit-locking.html)

选题出处见 [MIT 题库 · 数据库死锁](https://github.com/alitalhacoban/backend-interview-questions-2026/blob/3fd256cb5aeaf6871e5d8e78339e9108aeaedfda/docs/dbms/_partials/06-concurrency-control-and-isolation-questions.mdx#L6) · [小林 coding · MySQL 死锁](https://www.xiaolincoding.com/mysql/lock/deadlock.html)。

</details>

<a id="backend-q-read-after-edit"></a>
<details>
<summary>复制延迟与读一致性</summary>

用户保存了新昵称，立即打开个人主页却看到旧昵称。主库已经提交，主页读异步副本。你会如何满足刚修改完就能读到的要求？这样做的代价是什么？

- 把旧值解释为副本尚未重放这笔已提交的更改，指出提交成功和副本可读之间的时间差。 [PostgreSQL 17 · 备用库与同步复制](https://www.postgresql.org/docs/17/warm-standby.html)
- 提出能读到该次提交的路径，如短期回主库或等待目标副本重放到指定位置，并对应说明主库负载或等待时间的代价。 [PostgreSQL 17 · 备用库与同步复制](https://www.postgresql.org/docs/17/warm-standby.html)

选题出处见 [MIT 题库 · 同步与异步复制](https://github.com/alitalhacoban/backend-interview-questions-2026/blob/3fd256cb5aeaf6871e5d8e78339e9108aeaedfda/docs/dbms/_partials/09-replication-sharding-and-nosql-questions.mdx#L2)。

</details>

<a id="backend-q-shard-events"></a>
<details>
<summary>分片键与热点</summary>

设备事件按时间不断写入，最常见的查询是看一台设备最近一天的记录。团队想按时间范围分片。你会怎样判断写入能否分散？换一种分片键后，同样的查询要去哪几个分片？

- 指出单调递增的时间可能把新写入集中到当前区间，并用键分布或各分片写入量检验这个风险。 [MongoDB · 分片键的选择](https://www.mongodb.com/docs/manual/core/sharding-choose-a-shard-key/)
- 给出与查询条件相符的分片键，例如按设备 ID 散列，并解释何时能够定向查询、何时需要跨分片。 [MongoDB · 分片键的选择](https://www.mongodb.com/docs/manual/core/sharding-choose-a-shard-key/)

选题出处见 [MIT 题库 · 范围分片与哈希分片](https://github.com/alitalhacoban/backend-interview-questions-2026/blob/3fd256cb5aeaf6871e5d8e78339e9108aeaedfda/docs/dbms/_partials/09-replication-sharding-and-nosql-questions.mdx#L5)。

</details>

### 缓存

<a id="backend-q-cache-invalidation"></a>
<details>
<summary>缓存失效</summary>

商品资料存放在数据库中，查询时会使用缓存。更新商品资料时，你会怎样安排数据库写入和缓存失效？为什么？

- 回答解释所选写库和失效顺序在什么条件下能缩短旧值可见的窗口。 [Azure Architecture Center · Cache-Aside Pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/cache-aside)
- 回答举出一种与所选顺序相符、会使请求读到旧值的时序。 [Azure Architecture Center · Cache-Aside Pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/cache-aside)

选题出处见 [牛客 · 作者回忆字节后端一面，缓存与数据库一致性](https://ac.nowcoder.com/discuss/1509544?type=0) · [JavaGuide · Redis 常见面试题总结（下）](https://www.javaguide.cn/database/redis/redis-questions-02.html)。

</details>

<a id="backend-q-hot-key-refresh"></a>
<details>
<summary>热点缓存重建</summary>

活动页允许价格短暂滞后。某个热门商品的缓存一过期，数据库读量就激增。你会怎么保护数据库？重建变慢时，页面返回什么？

- 回答说明一种能限制同一键同时回源数的机制，并能解释多个并发请求实际如何处理。 [Cloudflare · Sometimes I cache，缓存重建与回源](https://blog.cloudflare.com/sometimes-i-cache/)
- 回答说明重建未完成时返回旧值、等待或降级的条件，并把选择与业务可接受的延迟或陈旧时间联系起来。 [Cloudflare · Sometimes I cache，缓存重建与回源](https://blog.cloudflare.com/sometimes-i-cache/) · [Azure Architecture Center · Cache-Aside Pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/cache-aside)

选题出处见 [JavaGuide · Redis 常见面试题总结（下）](https://www.javaguide.cn/database/redis/redis-questions-02.html)。

</details>

### API 设计

<a id="backend-q-retry-shipping-label"></a>
<details>
<summary>写接口重试</summary>

商家创建运单时没有收到响应，再次提交后却打印了两张面单。怎样让客户端既能重试，又能确认同一笔请求的结果？

- 回答说明同一业务操作的重试如何复用标识，以及怎样区分有意创建的第二张运单。 [Stripe API · Idempotent requests](https://docs.stripe.com/api/idempotent_requests)
- 回答说明服务端怎样把请求标识与处理结果关联，使重复提交可以得到一致的业务结果。 [Stripe API · Idempotent requests](https://docs.stripe.com/api/idempotent_requests)

选题出处见 [PicPay 后端招聘作业 · 转账与通知](https://github.com/PicPay/picpay-desafio-backend/blob/eb9728ab143402d1918d2db4917b0514539c0018/readme.md) · [Senior Full-Stack Interview Handbook · Backend System Design](https://prajjwaljogdand.github.io/FullstackPreparation/backend-system-design/index)。

</details>

<a id="backend-q-activity-pages"></a>
<details>
<summary>连续翻页</summary>

流水列表按发生时间倒序，翻页时还会追加新记录，同一秒可能有多条。客户端拿什么翻下一页？怎样减少跨页重项和漏项？

- 回答给相同时间的记录指定稳定、唯一的先后次序，或给出等价的分页快照方案。 [PostgreSQL 17 · LIMIT and OFFSET](https://www.postgresql.org/docs/17/queries-limit.html)
- 回答演示下一页如何沿用上一页边界或快照，并说明插入一条新记录后会返回哪些记录。 [Stripe API · Pagination](https://docs.stripe.com/api/pagination) · [PostgreSQL 17 · LIMIT and OFFSET](https://www.postgresql.org/docs/17/queries-limit.html)

选题出处见 [Senior Full-Stack Interview Handbook · Backend System Design](https://prajjwaljogdand.github.io/FullstackPreparation/backend-system-design/index)。

</details>

### 并发控制

<a id="backend-q-last-slot"></a>
<details>
<summary>并发占用最后一个名额</summary>

两个窗口同时申请最后一个维修时段，都读到还有一个名额。你会怎样决定谁预约成功？另一个请求如何知道结果？

- 回答说明如何让资格判断和占用作为一个受并发保护的操作生效。 [PostgreSQL 17 · Transaction Isolation](https://www.postgresql.org/docs/17/transaction-iso.html)
- 回答依据条件更新的结果、唯一约束冲突或事务结果，区分本次占用成功和名额已被领取。 [PostgreSQL 17 · Transaction Isolation](https://www.postgresql.org/docs/17/transaction-iso.html)

选题出处见 [牛客 · 作者回忆美团后端一面，联合索引与并发更新](https://www.nowcoder.com/discuss/603340156334080000)。

</details>

<a id="backend-q-overlapping-edits"></a>
<details>
<summary>并发编辑与版本冲突</summary>

两位编辑都打开了公告第 7 版，各自修改后提交。产品要求第二位看到冲突并能保留自己的草稿。你会如何设计写入条件和冲突响应？

- 说明写入时原子比较版本并更新，例如以 ID 和旧版本为条件做 UPDATE，再检查影响行数。 [PostgreSQL 17 · Transaction Isolation](https://www.postgresql.org/docs/17/transaction-iso.html)
- 指出版本不匹配时返回冲突并让编辑基于最新内容合并，能说明直接重试覆盖会丢掉先提交的修改。 [PostgreSQL 17 · Transaction Isolation](https://www.postgresql.org/docs/17/transaction-iso.html) · [IETF RFC 9110 · 验证器与条件请求](https://datatracker.ietf.org/doc/html/rfc9110)

选题出处见 [MIT 题库 · 乐观与悲观并发控制](https://github.com/alitalhacoban/backend-interview-questions-2026/blob/3fd256cb5aeaf6871e5d8e78339e9108aeaedfda/docs/dbms/_partials/06-concurrency-control-and-isolation-questions.mdx#L5)。

</details>

### 网络与远程调用

<a id="backend-q-estimate-timeout"></a>
<details>
<summary>下游超时与重试预算</summary>

运费查询同时依赖另一个只读服务。用户最多愿意等一秒，而下游偶尔不返回。你如何分配等待时间，什么时候再试，什么时候返回降级结果？

- 回答把单次等待与整次请求剩余时间联系起来，给出停止等待的条件。 [Amazon Builders’ Library · Timeouts, retries, and backoff with jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/)
- 回答给可重试故障设置有限的尝试与退避，并说明何时结束重试以免继续放大下游负载。 [Amazon Builders’ Library · Timeouts, retries, and backoff with jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/)

选题出处见 [PicPay 后端招聘作业 · 转账与通知](https://github.com/PicPay/picpay-desafio-backend/blob/eb9728ab143402d1918d2db4917b0514539c0018/readme.md) · [Senior Full-Stack Interview Handbook · Backend System Design](https://prajjwaljogdand.github.io/FullstackPreparation/backend-system-design/index)。

</details>

<a id="backend-q-two-streams"></a>
<details>
<summary>TCP 与 UDP 的交付语义</summary>

现场比分应用既要显示最新的位置坐标，又要传输一份必须完整接收的成绩单。只比较 TCP 与 UDP，你会为两路数据各选什么？网络丢包时用户会看到什么？

- 把 TCP 的可靠有序字节流和 UDP 的数据报边界、可能丢失或乱序对应到两类业务需求。 [IETF RFC 9293 · TCP](https://www.rfc-editor.org/rfc/rfc9293.html) · [IETF RFC 8085 · UDP 应用指南](https://www.rfc-editor.org/rfc/rfc8085.html)
- 指出 TCP 丢包可能拖延后续数据交付，或给出 UDP 场景中丢弃过期坐标、检测缺失或补发的具体策略，并说明适用条件。 [IETF RFC 9293 · TCP](https://www.rfc-editor.org/rfc/rfc9293.html) · [IETF RFC 8085 · UDP 应用指南](https://www.rfc-editor.org/rfc/rfc8085.html)

选题出处见 [小林 coding · TCP 连接与 TCP/UDP](https://xiaolincoding.com/network/3_tcp/tcp_interview.html)。

</details>

<a id="backend-q-last-handshake"></a>
<details>
<summary>TCP 建连与握手状态</summary>

客户端已收到服务端的 SYN+ACK，发回的最后一个 ACK 却丢了。此刻两端分别以为连接到了哪一步？没有应用数据往来时，它们怎样才可能达成一致？

- 区分客户端发送最后确认后进入 ESTABLISHED 和服务端尚停在 SYN-RECEIVED 的状态。 [IETF RFC 9293 · TCP](https://www.rfc-editor.org/rfc/rfc9293.html)
- 沿消息顺序说明服务端超时后可重发 SYN+ACK、客户端再回确认，以及重试最终可能超时。 [IETF RFC 9293 · TCP](https://www.rfc-editor.org/rfc/rfc9293.html)

选题出处见 [小林 coding · TCP 连接与 TCP/UDP](https://xiaolincoding.com/network/3_tcp/tcp_interview.html)。

</details>

<a id="backend-q-catalog-validator"></a>
<details>
<summary>HTTP 缓存与条件请求</summary>

商品目录一天只更新几次。客户端缓存已经过期，仍保存着上次响应的 ETag。它怎样向服务器确认目录有没有变？两种结果各会传回什么？

- 说明用保存的 ETag 构造 If-None-Match 条件 GET，请服务器验证当前所选表示。 [IETF RFC 9110 · 验证器与条件请求](https://datatracker.ietf.org/doc/html/rfc9110) · [IETF RFC 9111 · HTTP 缓存与重新验证](https://datatracker.ietf.org/doc/html/rfc9111)
- 区分匹配时的 304 与复用已有正文，以及内容已变时正常 200 响应携带新正文和验证器。 [IETF RFC 9110 · 验证器与条件请求](https://datatracker.ietf.org/doc/html/rfc9110) · [IETF RFC 9111 · HTTP 缓存与重新验证](https://datatracker.ietf.org/doc/html/rfc9111)

选题出处见 [小林 coding · HTTP 常见面试题](https://xiaolincoding.com/network/2_http/http_interview.html)。

</details>

<a id="backend-q-dns-cutover"></a>
<details>
<summary>DNS 缓存与地址切换</summary>

域名从旧机房切到新机房，权威服务器已返回新地址，部分用户仍连到旧地址。你会到哪里比对结果？下次切换前要在什么时候调整 TTL？

- 区分权威记录与递归解析器的缓存，提出对照两处地址和剩余 TTL 来定位差异。 [IETF RFC 1034 · DNS 解析与缓存](https://datatracker.ietf.org/doc/html/rfc1034)
- 说明应提前下调 TTL 并等旧 TTL 的缓存有机会到期，再切地址；能把保留旧服务的时间与缓存寿命联系起来。 [IETF RFC 1034 · DNS 解析与缓存](https://datatracker.ietf.org/doc/html/rfc1034)

选题出处见 [小林 coding · 从输入网址到页面显示](https://xiaolincoding.com/network/1_base/what_happen_url.html)。

</details>

### 系统设计与技术取舍

<a id="backend-q-receipt-notification"></a>
<details>
<summary>业务提交与异步通知</summary>

退货登记成功后要发收件通知，通知服务却可能停机。登记接口何时可以告诉用户成功？通知服务恢复后，怎样补发并处理重复消息？

- 回答说明业务提交和待发送通知如何一起可靠记录，或给出能补回遗漏通知的等价机制。 [AWS Prescriptive Guidance · Transactional outbox pattern](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html)
- 回答说明重投递后，通知接收方怎样识别并处理同一次通知。 [AWS Prescriptive Guidance · Transactional outbox pattern](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html) · [Stripe API · Idempotent requests](https://docs.stripe.com/api/idempotent_requests)

选题出处见 [PicPay 后端招聘作业 · 转账与通知](https://github.com/PicPay/picpay-desafio-backend/blob/eb9728ab143402d1918d2db4917b0514539c0018/readme.md)。

</details>

<a id="backend-q-slow-workers"></a>
<details>
<summary>长短请求与负载均衡</summary>

三个相同实例轮询接收请求，有些请求耗时几秒，大部分只需几毫秒。某个实例已经积压，仍不断分到流量。你会怎样调整分配办法？上线后看什么才知道有效？

- 指出轮询只平摊请求数，提出与在途工作相关的办法，例如在连接数能反映负载时用最少连接。 [NGINX · HTTP 负载均衡](https://nginx.org/en/docs/http/load_balancing.html)
- 说明在相近流量下对比各实例的在途连接或排队状况与尾延迟，验证分配策略是否缓解积压。 [NGINX · HTTP 负载均衡](https://nginx.org/en/docs/http/load_balancing.html) · [Google SRE · 监控分布式系统的延迟与饱和度](https://sre.google/sre-book/monitoring-distributed-systems/)

选题出处见 [Veeam 招聘团队 · 后端开发面试准备指南](https://careers.veeam.com/en/Backend-Developer-Interview-Guide)。

</details>

<a id="backend-q-redeem-message"></a>
<details>
<summary>消息重复投递与业务幂等</summary>

积分消费者把奖励写进数据库后进程退出，还来不及提交消费位点。恢复后同一条消息再次到达。你怎样解释这次重复，又怎样保证业务只加一次积分？

- 按业务写入成功、位点尚未提交、从旧位点重放的顺序解释重复投递。 [Apache Kafka 4.1 · 消息投递语义](https://kafka.apache.org/41/design/design/)
- 用稳定事件标识去重并与奖励写入原子提交，或提出能处理同一故障窗口的等效设计。 [Apache Kafka 4.1 · 消息投递语义](https://kafka.apache.org/41/design/design/) · [PostgreSQL 17 · Transactions](https://www.postgresql.org/docs/17/tutorial-transactions.html)

选题出处见 [MIT 题库 · 至少一次投递与重复处理](https://github.com/alitalhacoban/backend-interview-questions-2026/blob/3fd256cb5aeaf6871e5d8e78339e9108aeaedfda/docs/kafka/_partials/04-delivery-semantics-questions.mdx#L2)。

</details>

<a id="backend-q-supplier-outage"></a>
<details>
<summary>故障依赖的熔断与探测</summary>

报价依赖连续超时，本服务的工作线程逐渐耗尽。要求继续处理能独立完成的请求。你会何时暂停向报价服务发请求？如何判断可以恢复正常流量？

- 给出观测失败的窗口或阈值，并说明熔断后如何快速返回可识别的降级结果。 [Microsoft Azure · 熔断模式](https://learn.microsoft.com/en-us/azure/architecture/patterns/circuit-breaker)
- 说明冷却后仅放行少量探测请求，根据探测结果逐步恢复或再次打开熔断器。 [Microsoft Azure · 熔断模式](https://learn.microsoft.com/en-us/azure/architecture/patterns/circuit-breaker)

选题出处见 [MIT 题库 · 熔断器的状态与重试](https://github.com/alitalhacoban/backend-interview-questions-2026/blob/3fd256cb5aeaf6871e5d8e78339e9108aeaedfda/docs/microservices/_partials/05-resilience-patterns-questions.mdx#L4-L5)。

</details>

<a id="backend-q-trace-order"></a>
<details>
<summary>跨服务追踪与慢请求定位</summary>

一次下单要经过网关、库存和运费服务。用户报慢，三边日志的时间又有重叠。你会如何找到同一请求的调用链，判断等待主要发生在哪一段？

- 说明请求上下文如何跨服务传递，并用 trace ID 与父子 span 关系关联同一次请求。 [OpenTelemetry · 跨服务上下文传播](https://opentelemetry.io/docs/concepts/context-propagation/)
- 结合 span 持续时间与先后或并行关系判断关键等待，能解释重叠调用的耗时怎样计入总延迟。 [OpenTelemetry · 跨服务上下文传播](https://opentelemetry.io/docs/concepts/context-propagation/) · [OpenTelemetry · 分布式追踪与 span](https://opentelemetry.io/docs/concepts/signals/traces/)

选题出处见 [MIT 题库 · 跨服务的 trace 与 span](https://github.com/alitalhacoban/backend-interview-questions-2026/blob/3fd256cb5aeaf6871e5d8e78339e9108aeaedfda/docs/microservices/_partials/06-observability-questions.mdx#L2-L3)。

</details>

### 操作系统

<a id="backend-q-worker-memory"></a>
<details>
<summary>进程、线程与共享状态</summary>

解析图片的服务准备从一个执行单元扩到四个。用同一进程的多个线程，或多个独立进程，分别怎样共享内存里的任务计数？一个执行单元严重崩溃时，影响范围有什么区别？

- 说明线程共享进程地址空间并需同步更新计数；独立进程通常需要进程间通信或显式共享内存。 [Linux man-pages · POSIX 线程](https://man7.org/linux/man-pages/man7/pthreads.7.html) · [OSTEP · 虚拟内存章节 Beyond Physical Memory: Policies](https://pages.cs.wisc.edu/~remzi/OSTEP/)
- 结合致命错误结束进程的情形，区分同进程线程共同受影响与独立工作进程的故障范围。 [Linux man-pages · POSIX 线程](https://man7.org/linux/man-pages/man7/pthreads.7.html) · [OSTEP · 虚拟内存章节 Beyond Physical Memory: Policies](https://pages.cs.wisc.edu/~remzi/OSTEP/)

选题出处见 [小林 coding · 进程、线程基础](https://xiaolincoding.com/os/4_process/process_base.html)。

</details>

<a id="backend-q-mostly-idle"></a>
<details>
<summary>I/O 多路复用与就绪事件</summary>

一台 Linux 网关维持两万条连接，每秒只有很少的连接发消息。用 poll 循环检查和用 epoll 等就绪事件时，应用分别怎样找到有数据的连接？切到边缘触发后，一次只读一小段会有什么后果？

- 区分 poll 每轮提交与检查描述符集合，以及 epoll 维护兴趣集合、等待并返回就绪条目。 [Linux man-pages · epoll](https://man7.org/linux/man-pages/man7/epoll.7.html)
- 指出边缘触发下未读完的数据可能等不到新的通知，并说明可用非阻塞读取直至 EAGAIN。 [Linux man-pages · epoll](https://man7.org/linux/man-pages/man7/epoll.7.html)

选题出处见 [小林 coding · I/O 多路复用](https://xiaolincoding.com/os/8_network_system/selete_poll_epoll.html)。

</details>

<a id="backend-q-evict-page"></a>
<details>
<summary>页面置换与访问局部性</summary>

内存只有三个页框，起初为空，依次访问 A、B、C、A、D。D 到达时，FIFO 和 LRU 分别换出谁？这段访问里什么信息使两个选择不同？

- 按页首次装入的顺序推得 FIFO 换出 A，并说明第二次访问 A 没有改变它的装入顺序。 [OSTEP · 虚拟内存章节 Beyond Physical Memory: Policies](https://pages.cs.wisc.edu/~remzi/OSTEP/)
- 按最近访问顺序推得 LRU 换出 B，并将与 FIFO 的差异对应到 A 被再次访问。 [OSTEP · 虚拟内存章节 Beyond Physical Memory: Policies](https://pages.cs.wisc.edu/~remzi/OSTEP/)

选题出处见 [小林 coding · 页面置换与调度](https://xiaolincoding.com/os/5_schedule/schedule.html)。

</details>

## AI 应用开发

[岗位配置](roles/ai_app/role.yaml) · [全部题面](roles/ai_app/questions.yaml) · [逐条评价要点](roles/ai_app/rubric.yaml)

### 检索增强生成

<a id="ai_app-q-retrieval-diagnosis"></a>
<details>
<summary>检索结果诊断</summary>

一个检索增强问答系统给出了错误答案。你会怎样用这次请求的检索结果判断下一步该排查哪里？

- 回答说明了如何检查召回片段是否包含回答该问题所需的信息。 [Microsoft Foundry · Retrieval-Augmented Generation evaluators](https://learn.microsoft.com/en-us/azure/foundry/concepts/evaluation-evaluators/rag-evaluators)
- 回答区分了未召回所需证据与已召回证据但生成答案未采用两种情况。 [Microsoft Foundry · Retrieval-Augmented Generation evaluators](https://learn.microsoft.com/en-us/azure/foundry/concepts/evaluation-evaluators/rag-evaluators)

选题出处见 [TextYess · AI Engineer 职责，RAG 管道与效果评估](https://engineering.textyess.com/careers/ai-engineer) · [AI Engineering Interview Guide · 提示词、RAG 与推理性能练习](https://github.com/ananttripathi/AI-Engineering-Interview-Guide)。

</details>

<a id="ai_app-q-manual-chunks"></a>
<details>
<summary>文档切分与检索验证</summary>

设备手册中，操作条件在表头，例外条款在下一段。客服搜索经常只找到其中一半。你会怎样改切分方式，如何验证它改善了检索？

- 回答解释一种保留必要上下文的切分或索引方式，并指出它保留了哪两部分的关系。 [Azure AI Search · Chunk documents for vector search](https://learn.microsoft.com/en-us/azure/search/vector-search-how-to-chunk-documents)
- 回答用同一组问题和已标出的所需证据比较改动前后检索结果。 [Microsoft Foundry · Retrieval-Augmented Generation evaluators](https://learn.microsoft.com/en-us/azure/foundry/concepts/evaluation-evaluators/rag-evaluators) · [Azure AI Search · Chunk documents for vector search](https://learn.microsoft.com/en-us/azure/search/vector-search-how-to-chunk-documents)

选题出处见 [TextYess · AI Engineer 职责，RAG 管道与效果评估](https://engineering.textyess.com/careers/ai-engineer) · [AI Engineering Interview Guide · 提示词、RAG 与推理性能练习](https://github.com/ananttripathi/AI-Engineering-Interview-Guide)。

</details>

<a id="ai_app-q-match-intent"></a>
<details>
<summary>向量表示与检索适配</summary>

知识库里写“解除自动续费”，用户问“怎么让它下个月别扣钱”。你会怎样用向量找出这条资料？如果两段话词面很像、意思却相反，又怎么发现这个问题？

- 解释如何用相容的查询和文档编码器表示两端文本，并按模型适用的相似度寻找语义接近的候选。 [Sentence Transformers · 语义检索与查询、文档编码](https://sbert.net/examples/sentence_transformer/applications/semantic-search/README.html) · [Microsoft Azure AI Search · 生成与使用嵌入](https://learn.microsoft.com/en-us/azure/search/vector-search-how-to-generate-embeddings)
- 提出同时包含同义表达和词面相近反例的查询集，检查目标文档和易混文档实际排在哪。 [Sentence Transformers · 语义检索与查询、文档编码](https://sbert.net/examples/sentence_transformer/applications/semantic-search/README.html) · [Microsoft Foundry · Retrieval-Augmented Generation evaluators](https://learn.microsoft.com/en-us/azure/foundry/concepts/evaluation-evaluators/rag-evaluators)

选题出处见 [MIT 题库 · 向量表示与相似度](https://github.com/ananttripathi/AI-Engineering-Interview-Guide/blob/153f48c4bb3d8488ecd26d70043e173debabeaa4/README.md#L173-L174)。

</details>

<a id="ai_app-q-replace-encoder"></a>
<details>
<summary>嵌入模型与索引迁移</summary>

知识库每天都有增量，要用新嵌入模型替换旧模型，又要持续提供搜索。你会怎样回填与切流？怎样确认新查询不会错配旧文档向量？

- 把文档索引与查询编码器绑定到同一兼容版本，即使维数相同也验证两者的表示空间。 [Microsoft Azure AI Search · 生成与使用嵌入](https://learn.microsoft.com/en-us/azure/search/vector-search-how-to-generate-embeddings)
- 说明如何并行建新索引、追上增量并对比检索效果，再成对切换查询编码器与索引并保留回退路径。 [Microsoft Azure AI Search · 索引重建与别名切换](https://learn.microsoft.com/en-us/azure/search/search-howto-reindex) · [Microsoft Azure AI Search · 生成与使用嵌入](https://learn.microsoft.com/en-us/azure/search/vector-search-how-to-generate-embeddings)

选题出处见 [MIT 题库 · 更换嵌入模型](https://github.com/ananttripathi/AI-Engineering-Interview-Guide/blob/153f48c4bb3d8488ecd26d70043e173debabeaa4/README.md#L189)。

</details>

<a id="ai_app-q-codes-and-paraphrases"></a>
<details>
<summary>关键词与向量检索融合</summary>

维修搜索里，有人只输“E-317”，也有人问“机器一直响但不启动”。如果同一个入口要兼顾两种问法，你会怎样取候选、合并排名并验证改动？

- 分辨精确型号适合词项匹配、症状改写可受益于语义相似，并解释为何两路都可能漏掉有用资料。 [Microsoft Azure AI Search · 混合搜索与排名融合](https://learn.microsoft.com/en-us/azure/search/hybrid-search-overview)
- 给出可复现的融合方式，例如按名次融合并对相同文档去重，再按编号、口语两组查询分别比较相关结果的位置。 [Microsoft Azure AI Search · 混合搜索与排名融合](https://learn.microsoft.com/en-us/azure/search/hybrid-search-overview) · [Microsoft Foundry · Retrieval-Augmented Generation evaluators](https://learn.microsoft.com/en-us/azure/foundry/concepts/evaluation-evaluators/rag-evaluators)

选题出处见 [MIT 题库 · 稀疏与稠密检索融合](https://github.com/ananttripathi/AI-Engineering-Interview-Guide/blob/153f48c4bb3d8488ecd26d70043e173debabeaa4/README.md#L125)。

</details>

<a id="ai_app-q-rank-before-reading"></a>
<details>
<summary>二阶段重排与延迟</summary>

客服搜索的前五十段里往往有答案，前五段却常挤着同一产品的无关说明。能多花的延迟有限。你会在哪里加重排？如果正确文档根本没被找回，这个改动能解决什么？

- 说明轻量检索先提供候选，再用查询与段落共同打分重排；指出重排只能调整已有候选的位置。 [Sentence Transformers · 先召回再重排](https://www.sbert.net/examples/sentence_transformer/applications/retrieve_rerank/README.html)
- 在固定查询上比较重排前后的前列相关性与延迟，并说明会怎样调整候选数量以满足时限。 [Sentence Transformers · 先召回再重排](https://www.sbert.net/examples/sentence_transformer/applications/retrieve_rerank/README.html) · [Microsoft Foundry · Retrieval-Augmented Generation evaluators](https://learn.microsoft.com/en-us/azure/foundry/concepts/evaluation-evaluators/rag-evaluators)

选题出处见 [MIT 题库 · 二阶段重排](https://github.com/ananttripathi/AI-Engineering-Interview-Guide/blob/153f48c4bb3d8488ecd26d70043e173debabeaa4/README.md#L126)。

</details>

<a id="ai_app-q-missing-subject"></a>
<details>
<summary>多轮检索的查询改写</summary>

用户先问“A7 耳机怎样配对”，接着问“那旧版也能用吗”。搜第二句话召回了大量无关产品。你会怎样得到检索用的问题，又怎样检查改写有没有改变用户原意？

- 说明可从对话带入已出现的 A7 和配对意图，保留“旧版”的不确定性；必要时先澄清版本指代。 [Microsoft Azure AI Search · 查询改写](https://learn.microsoft.com/en-us/azure/search/semantic-how-to-query-rewrite)
- 用原问与改写对照关键实体、型号等限定，并比较相关资料是否被保留或新召回。 [Microsoft Azure AI Search · 查询改写](https://learn.microsoft.com/en-us/azure/search/semantic-how-to-query-rewrite) · [Microsoft Foundry · Retrieval-Augmented Generation evaluators](https://learn.microsoft.com/en-us/azure/foundry/concepts/evaluation-evaluators/rag-evaluators)

选题出处见 [MIT 题库 · 检索查询变换](https://github.com/ananttripathi/AI-Engineering-Interview-Guide/blob/153f48c4bb3d8488ecd26d70043e173debabeaa4/README.md#L127)。

</details>

<a id="ai_app-q-small-context"></a>
<details>
<summary>上下文预算与证据编排</summary>

召回十二段条款，其中八段重复，还有一条例外决定这位用户能不能退款。提示词只放得下四段。你会把哪几段放进去、如何排序？怎样检查模型真的用到了例外？

- 说明在预算内去重、保留一般规则和适用例外，同时保留出处以便回查。 [Liu 等 · Lost in the Middle，TACL 2024](https://aclanthology.org/2024.tacl-1.9/) · [Microsoft Foundry · Retrieval-Augmented Generation evaluators](https://learn.microsoft.com/en-us/azure/foundry/concepts/evaluation-evaluators/rag-evaluators)
- 提出固定问题和证据、调换关键段落位置的对照，并检查结论与引用是否仍体现例外。 [Liu 等 · Lost in the Middle，TACL 2024](https://aclanthology.org/2024.tacl-1.9/)

选题出处见 [MIT 题库 · 长上下文中的证据位置](https://github.com/ananttripathi/AI-Engineering-Interview-Guide/blob/153f48c4bb3d8488ecd26d70043e173debabeaa4/README.md#L110)。

</details>

<a id="ai_app-q-conflicting-editions"></a>
<details>
<summary>冲突资料与适用版本</summary>

知识库有两版报销规则，旧版上限 500 元，新版 800 元；用户问的是上个月发生的费用。你会给检索加什么条件？手上材料怎样才足以回答？

- 指出要用费用日期与规则生效区间匹配，说明检索时怎样过滤或核对文档的版本与适用范围。 [Microsoft Azure AI Search · 按文档字段过滤](https://learn.microsoft.com/en-us/azure/search/search-filters)
- 说明答案应指向对该日期有效的条款，日期或效力仍不明确时明确指出需要补哪项信息。 [Es 等 · RAGAS，EACL 2024](https://aclanthology.org/2024.eacl-demo.16/) · [Microsoft Foundry · Retrieval-Augmented Generation evaluators](https://learn.microsoft.com/en-us/azure/foundry/concepts/evaluation-evaluators/rag-evaluators)

选题出处见 [MIT 题库 · 相互矛盾的资料](https://github.com/ananttripathi/AI-Engineering-Interview-Guide/blob/153f48c4bb3d8488ecd26d70043e173debabeaa4/README.md#L141)。

</details>

<a id="ai_app-q-team-notes"></a>
<details>
<summary>带权限的知识检索</summary>

同一个向量索引存放多个项目组的内部笔记。两位同事输入完全相同的问题，却有不同的阅读权限。你会在哪一步缩小候选范围？怎么验证其中一人的笔记不会出现在另一人的回答上下文里？

- 从可信身份取得允许的项目或文档范围，按访问元数据约束检索结果，确保送入模型的段落均有权读取。 [Microsoft Azure AI Search · 文档访问过滤](https://learn.microsoft.com/en-us/azure/search/search-security-trimming-for-azure-search)
- 用权限有差异的两个身份对同一查询检查实际送入生成阶段的文档 ID，并说明共享结果缓存也需按权限隔离或重新校验。 [Microsoft Azure AI Search · 文档访问过滤](https://learn.microsoft.com/en-us/azure/search/search-security-trimming-for-azure-search)

选题出处见 [MIT 题库 · 检索阶段的文档访问控制](https://github.com/ananttripathi/AI-Engineering-Interview-Guide/blob/153f48c4bb3d8488ecd26d70043e173debabeaa4/README.md#L225)。

</details>

### 工具调用

<a id="ai_app-q-ambiguous-booking"></a>
<details>
<summary>工具参数与澄清</summary>

用户说“把我的预约改到周二”，但有两个有效预约。模型已经给出一组改期参数。你的应用在真正调用接口前应做什么？下一轮怎么接？

- 回答说明执行前应校验工具参数，并用实际可选预约确认对象可以唯一确定。 [Anthropic · Define tools](https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools) · [Anthropic · Handle tool calls](https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls)
- 回答在对象有歧义时提出能区分两个预约的澄清问题，把写操作留到歧义消除之后。 [OpenAI Cookbook · 函数调用中的参数澄清示例](https://developers.openai.com/cookbook/examples/how_to_call_functions_with_chat_models)

选题出处见 [Jaseci Labs · AI Software Engineer 招聘作业，工具设计与缺失信息处理](https://github.com/jaseci-labs/take-home-ai-engineer/blob/c88bc2befc15a4891d5706b03cc0bbb85753a8f1/README.md)。

</details>

<a id="ai_app-q-duplicate-work-order"></a>
<details>
<summary>工具调用结果不确定</summary>

助手调用创建工单的工具后超时，用户又催了一次。你如何查清是否已经创建？助手接下来可以向用户承诺什么？

- 回答说明如何用同一业务标识查询或幂等重试，从而确认工单状态并避免重复创建。 [Stripe API · Idempotent requests](https://docs.stripe.com/api/idempotent_requests)
- 回答让助手的对外表述与工具已确认的结果一致，在结果待核实时明确说明该状态。 [Anthropic · Handle tool calls](https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls)

选题出处见 [Jaseci Labs · AI Software Engineer 招聘作业，工具设计与缺失信息处理](https://github.com/jaseci-labs/take-home-ai-engineer/blob/c88bc2befc15a4891d5706b03cc0bbb85753a8f1/README.md) · [牛客 · 腾讯与百度大模型 / Agent 面经整理](https://www.nowcoder.com/discuss/878600528970735616)。

</details>

<a id="ai_app-q-repeated-search"></a>
<details>
<summary>工具循环的终止条件</summary>

助手连续三次用相同参数查同一份库存，三次都返回“暂无数据”，却又准备发起第四次。你会让程序怎么判断还要不要继续？停下后该怎样回应用户？

- 说明由程序跟踪工具、参数和结果，识别重复且无进展的操作，并设置总步数或耗时上限。 [Anthropic · Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)
- 说明停止后应报告已查范围和缺少的数据，必要时请求能改变查询条件的信息或交由人工处理。 [Anthropic · Building effective agents](https://www.anthropic.com/engineering/building-effective-agents) · [Anthropic · Handle tool calls](https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls)

选题出处见 [MIT 题库 · 重复工具调用](https://github.com/ananttripathi/AI-Engineering-Interview-Guide/blob/153f48c4bb3d8488ecd26d70043e173debabeaa4/README.md#L165)。

</details>

### 效果评估

<a id="ai_app-q-release-evaluation"></a>
<details>
<summary>版本变更与效果评估</summary>

客服助手换了提示词，演示时回答更流畅。上线前，你会让新旧版本回答什么，凭什么决定可以发布？

- 回答让两个版本处理相同且能代表实际使用情况的输入，并说明其中覆盖的一类易错情况。 [Anthropic · Demystifying evals for AI agents](https://www.anthropic.com/research/demystifying-evals-for-ai-agents)
- 回答预先给出可观察的通过条件，并说明某一重要类别退步时怎样影响发布决定。 [Anthropic · Demystifying evals for AI agents](https://www.anthropic.com/research/demystifying-evals-for-ai-agents) · [Microsoft Foundry · Retrieval-Augmented Generation evaluators](https://learn.microsoft.com/en-us/azure/foundry/concepts/evaluation-evaluators/rag-evaluators)

选题出处见 [TextYess · AI Engineer 职责，RAG 管道与效果评估](https://engineering.textyess.com/careers/ai-engineer) · [AI Engineering Interview Guide · 提示词、RAG 与推理性能练习](https://github.com/ananttripathi/AI-Engineering-Interview-Guide)。

</details>

<a id="ai_app-q-three-relevant"></a>
<details>
<summary>检索召回率与精确率</summary>

某个查询有三段已知相关资料，取回的前五段中有两段相关。你怎样算 Precision@5 和 Recall@5？如果把候选从五段加到十段，怎样判断是否值得？

- 算出 Precision@5 为 2/5、Recall@5 为 2/3，并分别说明分母是返回段落数与已知相关段落数。 [Manning 等 · 信息检索评价指标](https://nlp.stanford.edu/IR-book/html/htmledition/evaluation-of-unranked-retrieval-sets-1.html)
- 在同一批有相关性标注的查询上，对照两个截断位置的新增相关结果、无关材料与处理代价。 [Manning 等 · 信息检索评价指标](https://nlp.stanford.edu/IR-book/html/htmledition/evaluation-of-unranked-retrieval-sets-1.html) · [Microsoft Foundry · Retrieval-Augmented Generation evaluators](https://learn.microsoft.com/en-us/azure/foundry/concepts/evaluation-evaluators/rag-evaluators)

选题出处见 [MIT 题库 · 检索指标](https://github.com/ananttripathi/AI-Engineering-Interview-Guide/blob/153f48c4bb3d8488ecd26d70043e173debabeaa4/README.md#L131-L136)。

</details>

<a id="ai_app-q-warranty-claims"></a>
<details>
<summary>答案相关性与证据支持</summary>

用户问保修多久，手册只说“一年”。回答写“一年，寄回免邮”。你会怎样分别评价它是否答到问题、每个事实是否有依据？如何把问题定位到检索或生成？

- 把保修期限和免邮信息拆为两条，辨认回答切中提问，同时指出当前证据只支持期限。 [Es 等 · RAGAS，EACL 2024](https://aclanthology.org/2024.eacl-demo.16/)
- 回查交给生成器的段落和知识库原始资料，区分资料存在但未找回、资料缺失、生成器自行增加说法。 [Microsoft Foundry · Retrieval-Augmented Generation evaluators](https://learn.microsoft.com/en-us/azure/foundry/concepts/evaluation-evaluators/rag-evaluators) · [Es 等 · RAGAS，EACL 2024](https://aclanthology.org/2024.eacl-demo.16/)

选题出处见 [MIT 题库 · 回答依据与相关性](https://github.com/ananttripathi/AI-Engineering-Interview-Guide/blob/153f48c4bb3d8488ecd26d70043e173debabeaa4/README.md#L272)。

</details>

<a id="ai_app-q-swap-answers"></a>
<details>
<summary>模型评委的校准</summary>

团队用另一个模型从两份客服回答里选较好的一份。只交换展示顺序，胜者有时就变了。你会设计什么对照？最终怎样决定这个评委可以承担哪些评审工作？

- 在其他条件相同时交换同一对回答的次序，保留回答身份并统计交换后偏好是否反转。 [Zheng 等 · 用 MT-Bench 比较模型评委与人评](https://arxiv.org/abs/2306.05685)
- 用人工评审过的样本按评分维度比较一致程度，并给高分歧或高代价的情形安排复核。 [Zheng 等 · 用 MT-Bench 比较模型评委与人评](https://arxiv.org/abs/2306.05685) · [Anthropic · Demystifying evals for AI agents](https://www.anthropic.com/research/demystifying-evals-for-ai-agents)

选题出处见 [MIT 题库 · 模型评委的偏差](https://github.com/ananttripathi/AI-Engineering-Interview-Guide/blob/153f48c4bb3d8488ecd26d70043e173debabeaa4/README.md#L268-L271)。

</details>

### 提示词设计

<a id="ai_app-q-missing-receipt-field"></a>
<details>
<summary>结构化抽取与缺失值</summary>

系统要从报修邮件提取设备型号、故障和联系方式。有些邮件没有电话。你怎样约定提示词和输出格式？收到 JSON 后如何决定能否入库？

- 回答为原文缺失的字段规定明确的输出方式，使应用能区分缺失信息和模型猜测。 [JSON Schema · Object，必填属性与字段类型](https://json-schema.org/understanding-json-schema/reference/object) · [DeepSeek API · JSON Output](https://api-docs.deepseek.com/guides/json_mode/)
- 回答给出入库前能拦下一项具体错误的校验，例如核对字段类型或把提取值对回原文。 [JSON Schema · Object，必填属性与字段类型](https://json-schema.org/understanding-json-schema/reference/object) · [Anthropic · Demystifying evals for AI agents](https://www.anthropic.com/research/demystifying-evals-for-ai-agents)

选题出处见 [Jaseci Labs · AI Software Engineer 招聘作业，工具设计与缺失信息处理](https://github.com/jaseci-labs/take-home-ai-engineer/blob/c88bc2befc15a4891d5706b03cc0bbb85753a8f1/README.md) · [AI Engineering Interview Guide · 提示词、RAG 与推理性能练习](https://github.com/ananttripathi/AI-Engineering-Interview-Guide)。

</details>

<a id="ai_app-q-example-bias"></a>
<details>
<summary>少样本示例与泛化</summary>

给工单分类器加了三条相似的“退款”示例后，它把许多咨询也判成退款。你会怎样调整示例？怎样知道变化来自示例选择？

- 说明应选择跨类别、能区分边界的示例，并让示例标签与同一分类规则相符。 [Anthropic · 提示设计中的示例选择](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices)
- 固定模型、其余提示词和未作示例的检查样本，对比调整前后各类别的误判。 [Anthropic · Demystifying evals for AI agents](https://www.anthropic.com/research/demystifying-evals-for-ai-agents) · [Anthropic · 提示设计中的示例选择](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices)

选题出处见 [MIT 题库 · 少样本提示的适用边界](https://github.com/ananttripathi/AI-Engineering-Interview-Guide/blob/153f48c4bb3d8488ecd26d70043e173debabeaa4/README.md#L106)。

</details>

### 模型调用

<a id="ai_app-q-model-retry"></a>
<details>
<summary>模型调用失败恢复</summary>

摘要服务偶尔返回 503，同一批请求里还有一些因输入格式错误返回 400。你会如何分别处理？怎样防止一个故障耗尽整批任务的等待时间？

- 回答根据错误性质区分可短暂等待后重试的故障和需要先修正请求的问题。 [DeepSeek API · Error Codes](https://api-docs.deepseek.com/quick_start/error_codes/)
- 回答用次数上限或截止时间约束退避重试，并说明超过上限后任务进入什么状态。 [Amazon Builders’ Library · Timeouts, retries, and backoff with jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/) · [DeepSeek API · Error Codes](https://api-docs.deepseek.com/quick_start/error_codes/)

选题出处见 [牛客 · 腾讯与百度大模型 / Agent 面经整理](https://www.nowcoder.com/discuss/878600528970735616)。

</details>

### 成本与延迟

<a id="ai_app-q-slow-summary"></a>
<details>
<summary>响应延迟与成本取舍</summary>

产品把摘要变长后，用户说等待变久，账单也涨了。你先量哪些数据？如果改用流式返回或缩短答案，怎样比较收益和代价？

- 回答区分首个 token 到达时间与完整响应时间，并能说明流式展示主要改变哪段用户体验。 [Microsoft Foundry · Model performance and latency](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/latency)
- 回答在可比任务上用实际输入、输出用量估算费用，并提出一项用来检查摘要质量是否下降的指标。 [DeepSeek API · Models & Pricing，输入与输出 token 的计费口径](https://api-docs.deepseek.com/quick_start/pricing/) · [Anthropic · Demystifying evals for AI agents](https://www.anthropic.com/research/demystifying-evals-for-ai-agents)

选题出处见 [AI Engineering Interview Guide · 提示词、RAG 与推理性能练习](https://github.com/ananttripathi/AI-Engineering-Interview-Guide)。

</details>

<a id="ai_app-q-pipeline-wait"></a>
<details>
<summary>分阶段追踪与首字延迟</summary>

用户反馈助手开口太慢；一次请求先编码、检索、重排，再流式生成。你会记录哪些时间点，才能区分慢在检索链路、等模型首字，还是模型输出后续文字？

- 用同一请求的追踪标识关联各阶段，记录它们的起止时间并保留并行、串行关系。 [OpenTelemetry · 分布式追踪与 span](https://opentelemetry.io/docs/concepts/signals/traces/)
- 分开度量到首个 token 的端到端时间、发给模型到首个 token 的等待，以及首字后的生成耗时，用阶段数据解释瓶颈。 [Microsoft Foundry · Model performance and latency](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/latency) · [OpenTelemetry · 分布式追踪与 span](https://opentelemetry.io/docs/concepts/signals/traces/)

选题出处见 [MIT 题库 · 多阶段链路追踪](https://github.com/ananttripathi/AI-Engineering-Interview-Guide/blob/153f48c4bb3d8488ecd26d70043e173debabeaa4/README.md#L258)。

</details>
