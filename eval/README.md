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
