# OpenMAIC 参考说明

按 [ADR-0001](decisions/0001-greenfield-with-openmaic-reference.md)，本项目是新建项目，[THU-MAIC/OpenMAIC](https://github.com/THU-MAIC/OpenMAIC)（MIT 协议）只是背景资料中提到过的参考。

**默认不需要阅读 OpenMAIC。** 实现任何功能时，以 `docs/architecture.md`、`docs/data-model.md` 和实现方案原文为准。OpenMAIC 是面向“多 Agent 互动课堂”的大型开源平台，它的很多设计服务于那个场景（课堂角色扮演、通用 Agent 运行时、素材库、匿名用户、多服务商配置），放到面试练习里大多是**过度设计或反例**。

## 实现方案第 7 节提到的文件：逐个结论

链接固定在实现方案引用的 commit `a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb`。

| OpenMAIC 文件 | 结论 | 唯一值得借鉴的点 | 不要学 |
| --- | --- | --- | --- |
| [lib/pbl/v2/prompts/simulator-system.md](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/lib/pbl/v2/prompts/simulator-system.md) | **反例** | 无 | 它要求角色“绝不让学习者解释理由”“绝不评价”“绝不追问为什么”。面试官恰恰需要追问原因、取舍和个人贡献。面试官提示词按实现方案第 3 节**从零编写**，不要参照此文件 |
| [lib/audio/asr-providers.ts](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/lib/audio/asr-providers.ts) | **反例**（返回结构） | 按服务商拆函数的组织方式 | 返回值只有 `{ text }`，没有说话人和时间戳。本项目的 ASR 接口必须返回逐段文字、说话人标签和起止时间（architecture.md 9.2） |
| [lib/document/extractors/local-media.ts](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/lib/document/extractors/local-media.ts) | **反例**（转写方式） | 调用 ffmpeg 的细节：`execFile`、临时目录、清理 | 把音频按固定时长（600 秒）切块后逐块用纯文本 ASR 转写，时间只能对应块边界，说话人跨块也无法对齐。录音复盘必须使用支持说话人和时间戳的异步转写，不要切块拼接 |
| [lib/agent/runtime/build-agent.ts](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/lib/agent/runtime/build-agent.ts) | **不适用** | 无 | 基于 pi-agent-core 的通用工具调用循环（工具白名单、配额钩子、桩模型）。本项目的四个 Agent 都是“提示词 + 输出 schema + 程序控制”的单次或两次调用，**不需要 Agent 运行时或工具循环**（architecture.md 第 8 节） |
| [lib/server/generation/run/start.ts](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/lib/server/generation/run/start.ts) | **过重** | 启动任务前先做检查，失败时给出调用方能处理的原因 | 模型槽位授权、生成钩子注册表、多种运行上限。本项目的课程生成就是一个带幂等键的后台任务 |
| [app/api/materials/route.ts](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/app/api/materials/route.ts) | **过重** | 读取请求体之前先检查文件类型和大小上限；不属于当前用户的资源返回 404 | 配额预留、素材库作用域、会话素材、Agent 运行时依赖、`@openmaic/storage` |
| [lib/server/identity/host/README.md](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/lib/server/identity/host/README.md) | **只借鉴一个思路** | 身份只在一个地方解析（本项目是 `requireOwner()`），并用检查手段防止其他地方绕过 | 匿名用户 cookie 预签发、网关身份头、可插拔认证方法注册。本项目是邀请制账户（ADR-0002） |

## 整体上不要从 OpenMAIC 引入的东西

- 通用 Agent 框架或工具调用循环（pi-agent-core、LangChain、CopilotKit 等）
- 代码执行沙箱（e2b）、浏览器端数据存储（Dexie / IndexedDB）
- 内部 package（`@openmaic/*`）、monorepo 结构、构建前同步脚本
- 模型槽位、按功能配置不同服务商的配置系统
- 完整课堂、白板、PPT 导出等与面试无关的功能
- i18n 框架（本项目首版只有中文界面）

## 如果确实要看或移植

- 查看文件：`gh api "repos/THU-MAIC/OpenMAIC/contents/<path>?ref=a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb" --jq .content | base64 -d`
- 只借鉴上表“唯一值得借鉴的点”。要借鉴表外的内容，先在 PR 中说明理由。
- 复制了实质性代码时，在文件头注明来源，并在 PR 描述中写明：

```ts
/**
 * Adapted from THU-MAIC/OpenMAIC (MIT License)
 * https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/<path>
 * Copyright (c) THU-MAIC contributors. Modified for PrepLoop.
 */
```
