# content/：岗位配置与知识卡片

运行时只读的业务内容。在项目根目录运行 `pnpm content:check`，即可查看每个岗位的版本、技能数、参考题数、评价要点数及正式知识卡片、段落数量。该命令也由 `pnpm check` 和 CI 执行。

## 目录

```
content/
  roles/
    backend/
      role.yaml        岗位信息、version、技能目录、课程要求、追问规则
      questions.yaml   问题模板（引用技能和评价要点）
      rubric.yaml      评价要点（带 rubricVersion）
    ai_app/
      ...
  knowledge-cards/
    backend/<area>/<card-slug>.md
    ai_app/<area>/<card-slug>.md
```

## ID 规则

- 技能：`<roleId>.<area>.<topic>`，如 `backend.cache.invalidation`、`ai_app.rag.retrieval`。
- 评价要点：`<skillId>.<point>`，如 `backend.cache.invalidation.consistency`。
- 问题模板：`<roleId>.q.<slug>`。
- 卡片：`card.<roleId>.<slug>`；段落 ID 由程序生成：`<cardId>#p<n>`。
- ID 一经被面试、复盘或评测引用就不能改名；废弃时标记 `deprecated: true`。

## 查看题库

[两岗考点与完整题目](role-coverage.md)可以按岗位、领域和技能展开，查看题面、两项评价要点及各自依据。MIT 改编题链接到上游具体行并保留[许可声明](licenses/)。[公开面经覆盖抽查](../docs/role-coverage-audit.md)列出能直接评价、部分涉及和待补的主题。面试官可在简历没有涉及的领域提出新问题，出题规划见 [ADR-0006](../docs/decisions/0006-interview-question-generation.md)。

| 岗位 | 技能、追问与短课要求 | 主问题 | 评价要点 |
| --- | --- | --- | --- |
| 后端开发 | [数据库、缓存、API、并发、网络与取舍](roles/backend/role.yaml) | [后端练习题](roles/backend/questions.yaml) | [后端评价要点](roles/backend/rubric.yaml) |
| AI 应用开发 | [RAG、工具调用、评估、提示词、模型与性能](roles/ai_app/role.yaml) | [AI 应用练习题](roles/ai_app/questions.yaml) | [AI 应用评价要点](roles/ai_app/rubric.yaml) |

## 读一份岗位配置

以缓存失效为例，`backend.q.cache-invalidation` 引用技能 `backend.cache.invalidation`。其中一个评价要点 `backend.cache.invalidation.stale-read` 指向同一技能，要求回答举出一次可能读到旧值的时序。

| 文件 | 字段和含义 |
| --- | --- |
| `role.yaml` | `roleId` 与目录同名。`name` 是岗位名称。`skills` 按 `areaId`、`title` 分组，每组的 `topics` 列出 `skillId` 和标题。`followUpPolicy.rules` 用 `when` 和 `ask` 描述什么情况下可以追问什么。`maxFollowUps` 是每个主问题的追问上限，省略时为 2，设为 0 可关闭追问。`lessonRequirements` 列出短课要求。 |
| `questions.yaml` | `questionTemplates` 的每项包含 `questionTemplateId`、`prompt`、`skillIds` 和 `criterionIds`。每个主问题模板至少引用一项技能和一个评价要点。 |
| `rubric.yaml` | `criteria` 的每项包含 `criterionId`、`skillId` 和 `description`。描述应指出能在回答中观察到什么。 |

新岗位在 `role.yaml.sources` 逐条列出岗位内唯一的 `sourceId`、来源类别 `kind`、标题 `title` 与公开 HTTPS 地址 `url`。问题的 `inspirationIds` 指向公司作业、面经、社区题集或岗位说明。每条评价要点的 `referenceIds` 单独指向技术资料。同一来源可被多个题目引用。已有来源目录的配置必须给所有模板和评价要点标明相应用途的出处。加载器也支持早期整份没有来源目录的格式。检索结果另行保存卡片版本与具体段落。

技能、问题模板和评价要点使用唯一 ID。引用必须存在，每个问题引用的要点都应属于该题列出的技能。校验失败时命令以非零状态退出，并显示文件和出错位置，例如 `backend/questions.yaml.questionTemplates[0].criterionIds[0]`。

增加岗位时，在 `roles/` 下添加以小写岗位 ID 命名的目录和上述三份 YAML。服务端从项目根目录调用 `loadRoleConfig(roleId)`，首次读取时校验该岗位的所有文件。成功后按岗位缓存，每次返回独立副本。读取失败后可以修正文件并重试。修改已加载的内容后，重新运行校验命令或重启常驻进程以读取新版本。

## 版本

- `role.yaml.version` 标识整个岗位配置，业务记录中的 `roleConfigVersion` 取此值。三份文件中任一份的内容变更时，提升这个总版本。
- 变更题目时，同时提升 `questions.yaml.version`，加载后可从 `questionsVersion` 读取。变更评价要点时，同时提升 `rubric.yaml.rubricVersion`。三种版本均用非空字符串，如 `'0.1.0'`。
- 修改卡片正文时提升卡片 `version`。

## 首批知识卡片

岗位配置 `0.3.0` 列有 47 项技能。本批覆盖六个优先领域的全部 27 项，每项至少有一张能作为复盘依据的卡片。卡片版本均为 `1`，正文按段落独立检索。题库提供练习场景，卡片提供可追溯的技术依据。[岗位参考题及评价要点](role-coverage.md)

| 岗位和领域 | 覆盖技能 | 卡片 | 可核对的内容 |
| --- | ---: | ---: | --- |
| 后端 · [数据库](knowledge-cards/backend/database/) | 6 | 7 | 联合索引与执行计划、事务原子性与快照、死锁恢复、副本可见性、分片键 |
| 后端 · [缓存](knowledge-cards/backend/cache/) | 2 | 3 | 并发更新时旧值怎样回到缓存、冷缓存并发回源、过期副本的重新验证 |
| 后端 · [API 设计](knowledge-cards/backend/api/) | 2 | 3 | 写接口的幂等键、分页需要的唯一排序、对象游标 |
| AI 应用 · [RAG](knowledge-cards/ai_app/rag/) | 10 | 10 | 证据缺失定位、切块、向量表示与迁移、混合检索与重排、改写、上下文预算、版本与权限过滤 |
| AI 应用 · [工具调用](knowledge-cards/ai_app/tools/) | 3 | 3 | 缺失参数的澄清、写操作超时后的核对、循环停止条件 |
| AI 应用 · [效果评估](knowledge-cards/ai_app/evaluation/) | 4 | 5 | 版本回归、前 K 条的精确率与召回率、切题与证据支持、评委顺序偏好 |

### 用面试问题试搜

在仓库根目录运行下面两条命令，可从当前岗位的全部卡片检索。返回的 JSON 含实际段落、卡片版本、来源链接和资料版本。命令末尾追加技能 ID 可缩小检索范围。

```bash
pnpm --silent content:search backend "先删缓存再写数据库，为什么旧价格会被重新放进缓存？"
pnpm --silent content:search ai_app "产品编号要精确匹配，同义问法又要找到，关键词和向量的两份排名怎么合并？"
```

- **旧价格回填**的首条结果是 `card.backend.cache-aside-writes#p2`。更新者删了缓存，另一个读请求在写库之前取到旧价格并放回缓存。用户仍可能在写库完成后读到旧价格。[卡片全文](knowledge-cards/backend/cache/cache-aside-writes.md) · [微软原文中的更新顺序](https://learn.microsoft.com/en-us/azure/architecture/patterns/cache-aside#example)
- **两路检索**的首条结果是 `card.ai_app.hybrid-ranking#p2`。同一文档在关键词排名和向量排名中各有一次贡献，倒数排名融合把它们累加到这个文档上。[卡片全文](knowledge-cards/ai_app/rag/hybrid-ranking.md) · [微软混合检索说明](https://learn.microsoft.com/en-us/azure/search/hybrid-search-overview#how-does-hybrid-search-work) · [RRF 计分原文](https://learn.microsoft.com/en-us/azure/search/hybrid-search-ranking)

### 原有参考题的检索结果

2026-11-20，取上述 27 项技能原有的 27 道练习题，每题按原文运行一次 `bm25-v1`。带题目已知技能标签时，27 道都有可引用段落。仅限定岗位时，21 道首条即为同技能段落，另有 5 道在第二或第三条找到。这里按段落所属技能计数。新问题的检索质量和回答评分质量仍需另外验证。

余下的一道问耳机配对与“旧版”的指代。仅给岗位时，前三段均属其他技能。用下列原题复查，末尾追加 `ai_app.rag.query-rewrite` 可对照查询改写卡片。[原题及评价要点](role-coverage.md#ai_app-q-missing-subject)

```bash
pnpm --silent content:search ai_app "用户先问“A7 耳机怎样配对”，接着问“那旧版也能用吗”。搜第二句话召回了大量无关产品。你会怎样得到检索用的问题，又怎样检查改写有没有改变用户原意？"
```

## 知识卡片的编写与检索

正式卡片放在 `content/knowledge-cards/<roleId>/<areaId>/*.md`。每个文件以两行 `---` 包住 YAML 元数据，正文用空行分段。下面的格式示例保存在单独目录，沿用相同的加载器和检索算法。[查看完整示例卡](examples/knowledge-cards/backend/database/transaction-snapshots.md)

| 字段 | 编写要求 |
| --- | --- |
| `id`、`version`、`title` | ID 为 `card.<roleId>.<slug>`，岗位内唯一。版本可用正整数或非空版本字符串，读取后统一为字符串。正文或来源出现改动时提升版本。 |
| `skills` | 至少一个本岗位已声明的技能，同一卡片可覆盖多个领域的技能。所在目录须对应已声明领域。 |
| `sourceTitle`、`sourceUrl`、`sourceVersion`、`retrievedAt` | 记录原始资料标题、完整的 HTTP(S) 来源地址、资料版本与查阅日期。没有发布版号时可写明资料的查阅版本。日期可写 `YYYY-MM-DD` 或带时区的 ISO 时间。 |

每个正文段落应能独立作为引用。ATX 标题行（例如 `## 场景`）不占段落编号，围栏代码块里的空行保留。首段编号为 `<cardId>#p1`。更换文件名、LF/CRLF 换行或段落间多加空行均不改变编号。插入、删除或重排正文段落时要提升卡片版本，历史检索快照保留当时的原文。

在仓库根目录运行下面的命令，可亲自复查“可重复读”搜到了什么。

```bash
pnpm content:search --example backend "可重复读 快照" backend.database.isolation
```

| 命中次序 | 卡片段落 | 该段解释什么 |
| --- | --- | --- |
| 1 | `card.backend.transaction-snapshots#p2` | 可重复读事务沿用第一条非事务控制语句建立的快照。 |
| 2 | `card.backend.transaction-snapshots#p1` | 在读已提交级别，每条普通 SELECT 开始时各自取得快照。 |

输出是完整 JSON，含每个段落的原文、BM25 分数、卡片版本、来源标题和链接。去掉 `--example` 会查询正式卡片目录。可以省略技能标签以检索整个指定岗位，也可以提供多个标签匹配其中任意一个。有标签但没有匹配的卡片、查询没有匹配词或正式目录为空时，都返回空 `hits`。来源链接的存在和格式由 `pnpm content:check` 离线校验，编写卡片时由作者核对链接对应的资料和版本。[PostgreSQL 原文](https://www.postgresql.org/docs/17/transaction-iso.html)
