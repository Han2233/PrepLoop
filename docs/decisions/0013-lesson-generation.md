# ADR-0013 可追溯的短课生成与服务端图示

- 状态：已接受
- 相关任务：M5-02
- 日期：2026-11-21

## 教学与依据

一节课围绕一个目标技能，选用真实检索到的知识卡片段落。学员先在一个假设场景中预测结果，接着对照图示解释机制，最后改变条件练习判断。复盘入口还要求本次回答的已核验原话和学习任务。课程保留检索快照、逐步引用、实际模型和 PromptRef，方便回查依据。

提示词设计参考了本地 OpenMAIC 版本 `a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb` 的三份模板，PrepLoop 的提示词、结构与练习独立编写。

| OpenMAIC 模板 | 在 PrepLoop 中的运用 |
| --- | --- |
| `lib/prompts/templates/interactive-outlines/system.md` | 先确定希望学员做出的判断，再决定图中展示哪些状态。 |
| `packages/@openmaic/generation/templates/slide-actions/system.md` | 讲解词引导学员观察图中具体的位置或顺序，给正文补充口头提示。 |
| `packages/@openmaic/generation/templates/quiz-content/system.md` | 单选题用常见误解作干扰项，简答题给出可以自查的判断条件。 |

## 图示、校验与发布

用 `beautiful-mermaid` 在 worker 和阅读页的服务端渲染流程图或时序图。模型只可以生成节点、边、参与者和消息。服务端限制图的规模、校验结构与引用，再试渲染每张图。阅读页用独立的 SVG 图像展示，并提供图注。浏览器无需加载外部字体或绘图脚本。

结构化输出校验保证图可以生成、单选答案与选项一致、所引段落存在。教学结论是否准确仍需核对实际样例，尤其是并发事件的先后和缺少日志时可得出的结论。课程正文与任务检查点在一个事务内写入，生成失败可以重试。
