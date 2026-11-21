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

## 在本地浏览器查看标注报告

在项目根目录运行 `pnpm eval:annotate demo`，打开 [本机标注一致性报告](http://127.0.0.1:7616/)。端口被占用时可传 `--port 7617`。演示仅监听本机，读取 `scratch-handoff-01`，生成两份独立空白模板，再把两份已知的调试填写结果经真实导入和统计流程生成报告。可以展开一致要点、查看分歧两侧的原话，也可以下载各自的空白模板。关闭命令即可停止演示。

该调试案例的 4 个共同可比要点中，双方有 3 个对“能否判断”意见一致，一致率为 75%，Cohen’s κ 为 0.500。另有 1 个要点只有一方列出。报告共列出 2 个待复核要点。[调试案例](data/scratch/cases/dev/scratch-handoff-01.json) · [调试填写甲](data/scratch/annotations/raw/demo-a/scratch-handoff-01.json) · [调试填写乙](data/scratch/annotations/raw/demo-b/scratch-handoff-01.json)

### 导出、独立填写与导入

下面用同一份调试案例演练。命令可在 Windows、macOS 和 Linux 的项目根目录运行。

```bash
pnpm eval:annotate export first .data/annotations/first.json --scratch --case scratch-handoff-01
pnpm eval:annotate export second .data/annotations/second.json --scratch --case scratch-handoff-01
```

各人只领取自己的一份。模板含岗位、案例 ID、虚构简历、JD、问题、回答和上下文，初始 `points` 为 `null`。人工填写后，每个要点有 `pointId`、`expectedPoint`、布尔值 `judgeable` 和原话数组 `evidence`；评价规则 `criterionId` 与问题类型 `issueType` 可选。原话使用下文说明的 UTF-16 区间。暂未填写保留 `null`，确认本例无要点时填 `[]`。调试时可以把上面调试原件的 `points` 数组分别复制到两份模板中，保留各自的身份与原始材料。

```bash
pnpm eval:annotate import first .data/annotations/first.json --scratch --case scratch-handoff-01
pnpm eval:annotate import second .data/annotations/second.json --scratch --case scratch-handoff-01
pnpm --silent eval:annotate report first second --scratch --case scratch-handoff-01 --html .data/annotations/comparison.html
```

导入前核对整批案例的清单、源材料、标注人、要点 ID 和候选人原话。通过后，每个案例单独保存到所选数据目录的 `annotations/raw/<annotatorId>/<caseId>.json`。相同记录重复导入会跳过，与已有记录不同会报出文件位置并保留原件。导出文件和 HTML 报告使用新文件名，以保留先前填写或导出的版本。用浏览器直接打开生成的 `.data/annotations/comparison.html` 即可离线查看，命令的标准输出同时提供 JSON。

省略 `--case` 处理整个所选集合，默认是 `--split dev`，可选择 `--split test`。省略 `--scratch` 时读取人工维护的正式数据，导入时使用与导出相同的范围。调试和正式模板的来源标记会在导入时核对。正式标注由人独立填写，最终裁决仍由人保存到 `annotations/final/`。

### 一致性怎样计算

- 先按案例 ID 找到双方均已提交的原始标注，再按同一案例内的 `pointId` 对照。两人可以事先约定中性的标识；工具不会根据行号或近似文字推断两个要点相同。当双方都给出了规则 ID，两者必须一致；缺少共同规则时，预期要点文字需一致才能自动配对。同名但对应关系不清的记录单列待复核。
- 逐要点一致率的分母为可配对的要点数，分子为双方对 `judgeable` 给出同一布尔判断的数量。Cohen’s κ = (pₒ − pₑ) / (1 − pₑ)，pₒ 为上述一致率，pₑ 由两位标注者各自“可判断”和“不可判断”的占比计算。没有可比要点时两项均显示“不可计算”，pₑ = 1 时 κ 显示“不可计算”。[Cohen’s κ 的定义](https://scikit-learn.org/stable/modules/generated/sklearn.metrics.cohen_kappa_score.html)
- 单方要点、缺交案例和无法确认对应关系的数量另外展示。即使双方判断相同，表述、规则引用、问题类型或证据片段不同也会进入复核清单。仅调换相同证据片段的排列顺序不构成分歧。两人均提交空数组的案例计为双人已提交，并贡献零个可比要点。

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

## 逐题运行两种复盘

从仓库根目录执行。默认使用已有 scratch 开发案例和 FakeLLM。两组收到同一份岗位、简历、JD、题目、回答和相关对话。运行器只读取选定集合的案例，正式运行还读取划分与冻结清单。

```bash
pnpm eval:run start demo-01 --seed 42
pnpm eval:run resume demo-01
pnpm eval:run replay demo-01 --json
```

- `start` 按种子排列案例，每个案例的两组相邻执行，轮换先跑哪一组。开发时 `--pool dev` 选人工开发集，`--condition direct_llm` 或 `--condition review_pipeline` 可只跑一组。使用已配置的 DeepSeek 时在启动和续跑命令上加 `--live`。
- `Ctrl+C` 等当前条件写完再暂停。`resume` 核对原清单、输入和参数，跳过已有结果，并复用已保存的起草或核验阶段。进程意外退出时，结果尚未落盘的在途请求记作 `interrupted_call_unknown`，避免再次计费。失败保留在结果中，续跑返回原来记录的失败。
- `eval/runs/<runId>/` 保存清单、逐案例条件输出、逐次调用和失败原因。`replay` 仅读取清单和输出，重新汇总成功、失败、待运行和受影响案例。`--json` 包含输入快照、最终点评和中间产物。后续人工评分与质量指标使用这份输出。
- 正式主实验使用 `start <runId> --pool formal --freeze <experimentId> --live`，续跑和重放加 `--formal`。正式结果位于 `eval/runs/formal/<runId>/`。启动前由人确认划分和冻结记录，给包含清单的提交打 `freeze/<experimentId>` 标签。清单内填入冻结的代码提交，清单及运行记录可以在后续提交加入。
- `pnpm eval:run settings` 输出当前代码提交、模型别名、各阶段参数与 PromptRef、岗位与评价规则版本、知识卡片哈希和检索设置。卡片哈希使用全部已解析的岗位卡片，按 ID 排序、按对象键排序后计算 JSON 的 SHA-256。正式运行逐项比对，收到的模型指纹改变或成功响应缺少指纹时，立即停止并在清单中列出受影响案例。

## 导出盲评材料和计算主实验指标

用完成的双条件运行导出材料。命令只读取运行记录，不调用模型。以下两条可以用仓库已有的虚构案例重现格式，练习包不产生实验指标。

```sh
pnpm eval:run start blind-practice
pnpm eval:score export blind-practice practice --preview --reference demo-a --seed 42
```

导出目录为 `.data/blind/practice/`。两名评审各领自己的 `primary/` 或 `secondary/`，每人一份按编号排列的 Markdown 材料和一张空白 JSON 评分表。组织者单独保管 `organizer/`，其中包含条件对照、运行 ID、打乱顺序的种子。正式包读取运行引用的 Git 冻结版本及其人工最终标注，主评覆盖 80 份，复核只覆盖预选 10 个案例的两种条件。同一条件的名称、模型、草稿和内部编号不出现在评审材料中；措辞和引用风格仍可能提示来源。

正式实验中，人工最终标注先确定问题分母。`isProblem: true` 标记应检问题，`false` 标记正向或背景要点。旧标注中已填写 `issueType` 的要点默认属于应检问题；无问题可提交空要点列表。旧标注中既无问题类型、也未标明是否应检的要点，需要在冻结前由人确认。`judgeable` 表示可否依据回答判断，与要点是否要求指出遗漏或请求澄清分别记录。练习模式可以用单人的原始练习标注熟悉流程，材料会标明未经裁决。

评分表中的 `item` 对应反馈条目编号。问题条目填 `matchedPoint`（一个应检问题的编号，未匹配填 0）与 `advice`（整数 0–2）；已展现条目的这两栏保留 null。逐条填写 `unsupportedNegative`，标记反馈是否从信息不足推断出能力或经历问题。读完一份后将 `reviewed` 改为 true，包括没有条目的输出。两名评审独立保存自己的评分表，保留原件。

```sh
pnpm eval:score export RUN_ID review-round --formal
pnpm eval:score compare review-round primary-filled.json secondary-filled.json --out agreement.json --template resolution.json
pnpm eval:score score review-round primary-filled.json secondary-filled.json --resolved resolution.json --out metrics.json
```

`compare` 列出复核重叠份数、整份一致数、逐字段可比数、一致数与双方原值。裁决表只需人工填写有分歧的字段，再确认对应条目；没有分歧时可省略 `--resolved`。材料包和结果文件都使用新名字，保留旧版本。开发集也可使用同一流程，导出时省略 `--formal`。

- 按条件汇总 TP、FP、FN，再计算 Precision、Recall。多条发现匹配同一问题只计一个 TP，多余的发现计 FP。没有提出问题的有效输出单独计数，所有应检问题均为 FN。JSON 中 null 表示不可计算。
- 报告保留 0–2 分建议的总分、条数与均分，并单列信息不足案例数、无依据负面判断条数和涉及案例数。无建议条目时，建议均分不可计算。
- 同时给出整体与分岗位结果。以问题家族为单位有放回抽样 2,000 次，同一轮在两组保留相同的家族及其全部案例。报告完整复盘减直接提示的差值、95% 百分位区间、有效抽样轮数与种子；仅一个家族时只给点估计。
- 运行失败的案例、失败条件和原因列在报告中，该整对退出质量指标；有效空反馈仍参加计分。缺少一方记录的未完成运行和受模型指纹变化影响的运行不能作为一次已完成的比较导出。
