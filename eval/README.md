# eval/：评测数据与脚本

实验设计见 [docs/evaluation-protocol.md](../docs/evaluation-protocol.md)，目录规则见 [AGENTS.md](AGENTS.md)。

目录（随 M1-04、M3-04、M3-06 等任务逐步创建）：

```
eval/
  schemas/       zod schema：EvalCase、Annotation、HiddenFactSheet、RunManifest、FrozenConfig
  data/
    cases/dev/   cases/test/      人工编写的评测案例
    splits.json                   问题家族 / 项目场景 → split
    annotations/raw/<annotator>/  annotations/final/
    hidden-facts/                 追问评测的隐藏事实单
    scratch/                      非正式调试样例（不计入实验）
  frozen/        冻结清单
  runners/       运行脚本（pnpm eval:run）
  scoring/       盲评导出、指标计算
  runs/          运行结果；只有 runs/formal/ 提交到 git
```

## 复现一次泄漏拦截

在仓库根目录运行 `pnpm eval:validate`。这个只读命令先检查案例、标注、隐藏事实单、划分清单、冻结配置和运行记录，再扫描产品材料。CI 通过 `pnpm check` 执行同一命令。输出分别列出正式案例和 scratch 案例的数量。

```bash
pnpm eval:leakage --demo
```

这条演示命令把一段 scratch 占位回答放入内存里的模拟卡片。检查器报告下面的位置，并以 **退出码 1** 结束。它只在输出中显示来源 ID 和目标位置。示例也可以直接在 GitHub 上查看。[调试案例](data/scratch/cases/dev/scratch-format-01.json)

```text
演示/content/demo-card.md:3 — scratch-format-01/answer（连续 32 字符）
```

普通的 `pnpm eval:leakage` 读取正式测试集的回答、候选人或身份待确认的上下文发言，以及原始和最终标注中的预期要点、原话。所有隐藏事实单中的事实和待澄清要点也参与检查。目标是 `content/`、`src/`（含提示词和测试夹具）、`scripts/`、`drizzle/` 和存在时的 `prompts/` 下的 UTF-8 文本。

每个受保护字段单独比对。两端统一全半角等 Unicode 兼容形式和大小写，仅保留字母、汉字和数字。连续相同 **32 个 Unicode 字符**即报告，跨行也能定位到起始行。产品文件同时检查原文与常用 JSON 转义展开后的文字，以便识别序列化保存的段落。短于阈值的片段和语义改写需要另行检查。没有达到阈值的保护字段时，命令明确显示比对字段和扫描文件均为 0。

## 查看划分建议

```bash
pnpm --silent eval:split eval/data/scratch/split-index.json --dev-per-role 1 --test-per-role 2 --seed 7607
```

输入只含 `caseId`、`roleId`、`questionFamily` 和 `projectScenario`。在这组六行模拟索引中，`b1` 和 `b2` 共享问题家族，`b2` 和另一岗位的 `a1` 共享项目场景（完整 ID 带 `scratch-index-` 前缀），因此三条会一起进入同一集合。本例中三条均进入测试组。[查看模拟索引](data/scratch/split-index.json)

工具先找出由这些关系连通的整组案例，再按记录的种子选择满足各岗位配额的组合，输出 JSON 到标准输出。输入行顺序改变不影响结果。无法同时满足分组和配额时会报错。正式文字实验默认每个岗位开发 10、测试 20。负责人确认后将清单保存为 `eval/data/splits.json`。逐步录入期间，校验会独立检查现有开发和测试目录有无交叉。一旦有正式划分清单，校验还会核对两岗的 60 个 ID、分组字段、配额和实际目录。

## JSON 记录

| 记录 | 校验内容 |
| --- | --- |
| `EvalCase` | 全局唯一 `caseId`、已登记岗位、问题家族与项目场景。`input` 保存虚构简历、JD、问题、保留原样的回答和带身份的上下文。`answerCategory` 是可选的人工分类，置于 `input` 外。 |
| `Annotation` | `caseId`、要点 ID、预期要点、能否判断、可选的评价规则 ID 与问题类型、原话证据。原始标注的 `annotatorId` 与目录一致。正确回答可以有空的问题清单。 |
| `HiddenFactSheet` | 场景 ID、已存在的案例 ID、待澄清点，以及各有唯一 ID 的事实。事实单单独存放；未来评测运行器只向面试官提供岗位和案例的公开 `input`。 |
| `FrozenConfig` | 实验 ID、完整提交哈希、模型别名、实际指纹、发布版本、按用途冻结的生成参数与提示词引用、岗位和评价规则版本、知识卡片集合 SHA-256、检索参数及预选子集。 |
| `RunManifest` | 运行及实验 ID、条件、种子、提交、起止 UTC 时间和案例 ID。运行中 `endedAt` 为 `null`。正式运行须引用匹配的冻结清单与测试案例，开发运行可以将 `frozenConfigId` 置为 `null`。 |

证据用 `utteranceId`、`charStart`、`charEnd` 和 `quote` 表示。当前回答的保留发言 ID 为 `answer`。字符区间遵循 JavaScript UTF-16 的左闭右开语义，空格也占位置。校验会回到原案例逐字核对。数据格式见[案例和标注 schema](schemas/case.ts)与[运行和冻结 schema](schemas/experiment.ts)。

此阶段的示例只存放在 `data/scratch/`。正式案例、标注、事实单和划分由人工确认。生成冻结清单和打标签在 M7-01 实施，M3-04 负责运行前重算哈希以及写出每次调用、输出和失败记录。
