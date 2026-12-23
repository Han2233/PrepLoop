# 公共面试题库维护

`content/interview-bank.json` 是应用读取的公共题库快照。候选记录、面经线索、反馈和审核收据放在本地 `.data/interview-bank/ledger.json`。公共卡片保存任务、评价依据、专业来源和版本。首批卡片覆盖七类岗位。O13 分支追加 19 张原创草稿，63 张卡分布在 20 类互联网岗位。新增方向各有一张起步卡，仍需人工复核并持续补题。没有公开面经样本的卡片按核心职责和专业文档核对，不能据此声称是高频真题。候选记录只收允许使用的来源信息，不接入用户简历、回答、私有题库或正式评测集。

## 每周做一次

1. 运行 `pnpm bank:maintain report` 检查零散证据、待审核候选、审核差异和待处理反馈。可以在命令末尾加一个日期，只显示该日期之后的发布记录和所有未发布的候选。命令不写题库，可以加入自己的每周任务。
2. 按岗位、招聘阶段和轮次看缺口，查阅独立的公开面经或拿到明确授权。保存链接、日期和抽象考点，不留整段原文或作者资料。给同一人同一轮或跨站转载分配相同的 `sessionId`，同一原始来源的转载共用 `sourceGroup`。两个标识都使用自行分配的代号。
3. 提交候选后用 `show` 核对修改内容。相同 ID 和正文的提案只补证据。另一个 ID 与已有同岗位标题或基础题相同会被拒绝。意思相同但换了写法的题，审核者也应合并到已有 ID。至少有两场独立证据，或明确的岗位核心职责和专业出处，才可以审核通过。
4. 按当前分支工作流程审阅版本差异。人工确认题目、适用范围、来源与使用权限，确认候选人可以用题面信息作答，评价依据允许不同的合理思路。用发布命令更新分支中的快照，再运行检查并走内容审阅。发布命令只写本地文件。

## 候选格式

候选文件建议放在 `.data/interview-bank/`。以下是结构示例，写入时把 `card` 换成真实的公共卡片对象。改正文时沿用卡片 ID，版本加一。只补证据时可以使用现有的卡片对象。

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

反馈的三个分类是 `off-topic`、`duplicate` 和 `answer`。用报告里的索引结案。候选、证据和反馈留在维护者本地，可按团队习惯备份此文件。可发布的卡片版本由 Git 保存。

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
