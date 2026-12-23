# 公共面试题库维护

`content/interview-bank.json` 是应用读取的公共题库快照。候选记录、面经线索、反馈和审核收据放在本地 `.data/interview-bank/ledger.json`。公共卡片保存任务、评价依据、专业来源和版本。首批卡片覆盖七类岗位，O13 扩到二十类互联网岗位。O14 加入 20 张有公开面经线索和专业出处的原创题卡。没有公开面经样本的卡片按核心职责和专业文档核对，不能据此声称是高频真题。候选记录只收允许使用的来源信息，不接入用户简历、回答、私有题库或正式评测集。

## 每周做一次

1. 运行 `pnpm bank:maintain report`。先看 `feedbackQueue` 的答案存疑、重复和跑题，再看 `coverageByFamily` 里题卡与来源较少的岗位。补录之前可以用 `collect` 收取待处理反馈。命令后加日期可以筛选发布记录。
2. 选接下来要扩充的岗位，找不同招聘阶段和轮次的独立公开面经。整理岗位、抽象考点、来源与核对日期，不保留段落原文和作者资料。无法判断阶段或轮次时记为 `unknown`。
3. 用 `ingest` 批量提交来源。与现有卡片吻合的线索填该题卡的 ID。还没有卡片的考点使用同岗位的新 ID。达到两场的线索会出现在报告的 `ready_to_draft` 清单，供下一轮写题。用 `lead TOPIC` 展开逐条出处。
4. 用 `submit` 提交原创新题后，在 `reviewQueue` 排查待审核候选，用 `show` 对比版本、出处与评分依据。另一 ID 若与现有卡同题，证据补到原卡。同义题需要人工检查与归并。
5. 审核时核对使用权限与专业出处，确认题面信息够用、合理的不同答案可以通过。通过审核后可用 `publish` 更新本地快照，再运行内容检查并走分支审阅。

## 批量导入公开面经线索

`ingest` 接收人工核对的 JSON，写入本地维护台账。它只登记线索与已有卡的证据，不访问来源页面或写入应用的题库文件。字段示例如下，域名和代号仅用于展示格式。

```json
{
  "entries": [
    {
      "topicId": "product.first-use",
      "title": "首个会话的产品价值",
      "sample": {
        "url": "https://example.test/interview/first-source",
        "date": "2026-12-23",
        "scope": "界定新用户开始获得核心价值的行为",
        "basis": "public-reference",
        "sessionId": "pm-campus-001",
        "sourceGroup": "pm-original-post-001",
        "stage": "campus",
        "round": "professional"
      }
    }
  ]
}
```

```bash
pnpm bank:maintain ingest .data/interview-bank/weekly.json
pnpm bank:maintain report
pnpm bank:maintain lead product.first-use
```

一个来源提到几个考点时可以填多条，保留相同的场次和来源代号。每个考点使用稳定的 `topicId` 和标题。给同一场面试的复述沿用 `sessionId`，同一原始来源的跨站转载沿用 `sourceGroup`。带跟踪参数的同一原帖会按标准化链接去重。重复导入不会增加计数，一条无效记录会使整批失败，可以改正后重跑。

`coverageByFamily` 从题卡量较少的岗位排起，显示当前卡数、有面经记录的卡数，以及仍需采样或已经可起草的线索。它用于规划扩充，统计样本来自本地登记。题库有面经出处的比例和真实面试的出现频率是两回事。

## 候选格式

候选文件建议放在 `.data/interview-bank/`。以下是结构示例，写入时把 `card` 换成真实的公共卡片对象。改正文时沿用卡片 ID，版本加一。只补证据时可以使用现有的卡片对象。新卡沿用线索 ID 时会自动带入已收集的出处。若旧线索需要归并到同岗位的另一张卡，可在提案加上 `leadIds`（例如 `["product.first-use"]`），台账会记录关联。只使用已登记的线索时可以把 `samples` 留成空数组。

```text
action: upsert
card: 对照 content/interview-bank.json 填写的公共卡片对象
samples:
  - url: 公开面经地址
    date: YYYY-MM-DD
    scope: 此轮确认的抽象考点
    basis: public-reference
    sessionId: 此轮代号
    sourceGroup: 此来源代号
    stage: internship | campus | experienced | unknown
    round: professional | combined | manager | hr | unknown
```

提交的是 JSON。来源若经过许可，将 `basis` 设为 `permission` 并提供 `permissionRef`。公共卡片自身包含授权内容时，将 `card.license` 设为 `authorized`，并在候选顶层记录 `permission`。这些记录应说明允许的使用范围和可追溯凭据。明确来自岗位要求的考点可以附 `duty`，结构为 `url`、`date`、`scope` 和 `basis`。卡片的 `sourceUrl`、`sourceTitle`、`sourceVersion` 仍须指向能核对答案的专业资料。

```bash
pnpm bank:maintain submit .data/interview-bank/proposal.json
pnpm bank:maintain show PROPOSAL_ID
pnpm bank:maintain review PROPOSAL_ID approve maintainer "已核对来源和适用范围"
pnpm bank:maintain publish PROPOSAL_ID
pnpm bank:maintain report
```

审核退回用 `review PROPOSAL_ID return maintainer "理由"`。修订候选后重新提交。报告中的独立场次由原帖链接、`sessionId` 和 `sourceGroup` 一起去重。原帖和转载只算一次。分母是本地已入账证据中的独立场次，反映收录情况，不能当成某个岗位的真实考频。按阶段、岗位和轮次复查时，用 `show` 查看候选的逐条来源。跨网站署名或转载链不清楚时，人工核对后再分配代号。

## 反馈、修订和撤回

在项目主页选中含公共题卡的练习，展开「查看知识要点与评价依据」，可以点「太偏」「重复」「答案存疑」。登录后才能提交。服务端只接受当前快照里的题卡 ID 和版本。每个公共版本、类别、UTC 日期只生成一个空的标记文件，不保存用户标识、私有题目、简历或回答。多人同日反馈同一个问题会合并，不能用它估算用户人数。

运行周报前，若有反馈目录，先把标记收进本地待处理清单。使用自定义 `STORAGE_DIR` 时换成该目录下的 `card-feedback`。异地部署只需同步这个子目录。重复收取不会重新打开已处理的记录。

```bash
pnpm bank:maintain collect .data/storage/card-feedback
pnpm bank:maintain report
```

也可以手动登记并结案。

```bash
pnpm bank:maintain feedback product.activation 1 answer
pnpm bank:maintain report
pnpm bank:maintain resolve 0 "已提交修订候选"
```

反馈的三个分类是 `off-topic`、`duplicate` 和 `answer`。报告按同一题卡版本和问题分类汇总未处理的记录，答案存疑排在最前。处理后用 `feedbackQueue` 中的索引结案。候选、证据和反馈留在维护者本地，可按团队习惯备份此文件。可发布的卡片版本由 Git 保存。

发现许可撤回、题目失效或答案有严重错误时，把撤回原因写在候选文件中。

```json
{
  "action": "withdraw",
  "id": "product.activation",
  "version": 1,
  "reason": "原专业依据已失效"
}
```

按同一流程提交、审核、发布。撤回后从当前快照移除该条。收据保留撤回前的版本。如果后续恢复该 ID，版本继续递增。旧记录使用当时保存的题目和评价依据。发布过程按当前活跃版本核对冲突。进程异常终止后若有残留的 `.data/interview-bank/ledger.json.lock`，确认当前没有运行中的维护命令再移除锁。若快照已保存而收据未保存，再执行同一条 publish 命令可补齐收据。
