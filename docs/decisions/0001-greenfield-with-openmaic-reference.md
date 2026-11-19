# ADR-0001：新建项目，OpenMAIC 仅作参考

- 状态：已接受
- 日期：2026-11-19
- 相关：[实现方案第 7 节“开发对接位置”](../background/implementation-plan.md)、[OpenMAIC 参考说明](../openmaic-reference.md)

## 背景

实现方案第 7 节列出的“开发对接位置”指向 [THU-MAIC/OpenMAIC](https://github.com/THU-MAIC/OpenMAIC) 在 commit `a2aeffc` 的具体文件（Agent 运行时、面试行为提示词、课程生成入口、材料上传、ASR 与媒体处理、身份扩展点），文字也按“在 OpenMAIC 上改造”的思路描述了 ASR 和时间标记的不足。

OpenMAIC 是 MIT 协议的大型 pnpm monorepo：包含十多个内部 package、构建前需要多个同步脚本，依赖 e2b、copilotkit、pi-agent-core 等大量第三方库。本项目主要由 Codex 开发，组员 5 人，周期为一个学期。

## 决定

PrepLoop **新建一个精简的 Next.js 项目**，只包含面试业务需要的模块。OpenMAIC 作为设计参考：

1. 实现方案第 7 节的“对接位置”不再作为开发入口。逐个审阅后，其中 3 个是本项目需要避开的反例（课堂角色扮演提示词禁止追问理由；ASR 只返回文本；按 600 秒切块转写），3 个对本项目过重，1 个只借鉴“集中解析身份”的思路。结论见 [openmaic-reference.md](../openmaic-reference.md)，默认不需要阅读 OpenMAIC。
2. 如需移植代码，只移植单个文件或函数，改写为符合本项目分层（architecture.md）的形式，并在文件头注明来源与 MIT 协议（格式见 openmaic-reference.md）。
3. 不引入 OpenMAIC 的内部 package（`@openmaic/*`）和它特有的运行时依赖。
4. 课程/幻灯片生成做面向本项目的精简版本（分步讲解 + Mermaid 图示 + 讲解语音 + 互动题），不复刻 OpenMAIC 的完整课堂。

## 考虑过的其他方案

| 方案 | 优点 | 缺点 |
| --- | --- | --- |
| Fork OpenMAIC 再扩展 | 直接复用课程生成、多 Agent 课堂、TTS/ASR 接入 | 代码量和依赖大，构建复杂；大部分功能与面试无关；Codex 上下文难以覆盖，约束难以建立；需要持续处理上游结构 |
| 新建项目，参考 OpenMAIC（采纳） | 结构简单、边界清晰、易于用 lint 和文档约束；只做需要的功能 | 课程生成等能力需要自己实现精简版 |

## 影响

- 实现方案中“当前通用 ASR 返回值只有文本”等描述针对的是 OpenMAIC 现状；本项目从一开始就按带说话人和时间戳的结构设计 ASR 接口（architecture.md 9.2）。
- 身份扩展点的思路（集中的身份解析、`ownerId` 隔离）沿用，但实现采用 ADR-0002 中的认证方案。
