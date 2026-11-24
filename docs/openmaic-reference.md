# OpenMAIC 参考说明

按 [ADR-0001](decisions/0001-greenfield-with-openmaic-reference.md)，本项目是新建项目，[THU-MAIC/OpenMAIC](https://github.com/THU-MAIC/OpenMAIC)（MIT 协议）只是背景资料中提到过的参考。

**默认不需要阅读 OpenMAIC。** 实现任何功能时，以 `docs/architecture.md`、`docs/data-model.md` 和实现方案原文为准。OpenMAIC 是面向“多 Agent 互动课堂”的大型开源平台，它的很多设计服务于那个场景（课堂角色扮演、通用 Agent 运行时、素材库、匿名用户、多服务商配置），放到面试练习里大多是**过度设计或反例**。

例外是课堂：舞台式课堂（O1-21、O1-23、O1-24）和 HTML 互动组件（O1-25）按 [ADR-0024](decisions/0024-visual-refresh-and-stage-classroom.md)、[ADR-0026](decisions/0026-model-generated-html-widgets.md) 借鉴它的交互。做这些任务前先读下文“课堂”一节。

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

## 课堂

以下结论来自 commit `a2aeffc` 的源码，链接同样固定在这个 commit。

**一节课是脚本，不是版式模板。** 课程由若干页组成（幻灯片、测验、互动、项目），每页带一串按顺序执行的[动作](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/packages/@openmaic/dsl/src/action.ts)：讲解（等朗读结束再往下）、聚光、激光笔、视频、讨论，以及驱动互动组件的展开、高亮、注释和设置状态。幻灯片没有固定版式，由模型在 16:9 画布上摆放元素。固定的是页面类型、互动组件类型（模拟、流程图、代码、游戏、3D）和动作种类，每种页面或组件各有一份生成提示词（`packages/@openmaic/generation/templates/`）。

我们的课程结构不同：每步有一段写给安静阅读的正文、一段两三句的讲解词和一张图，只读正文、只看图或只听讲解都要能学会（ADR-0018）。所以不照搬“画面只放关键词、解释全放进讲解”，讲解词作字幕，正文留在阅读区。

### 照做或改着做

| OpenMAIC 文件 | 它的做法 | 我们怎么用 |
| --- | --- | --- |
| [lib/playback/engine.ts](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/lib/playback/engine.ts) | 播放器只有空闲、播放、暂停、问答四种状态。每次播放或跳转递增一个代次，旧的音频回调一律丢弃 | O1-21 照做，状态转换写成纯函数 |
| [lib/choreography/timing.ts](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/lib/choreography/timing.ts#L76-L121) | 没有音频时按字数估算停留：中文每字 150 ms，最少 2 秒，按倍速换算 | O1-21 照做：每步停留到音频播完或估算时间到，取较晚者。我们离线模式的朗读只是 0.2 秒提示音 |
| [components/edit/PlaybackChromeRoot.tsx](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/components/edit/PlaybackChromeRoot.tsx#L960-L1010) | 跨页自动播放默认关闭（[设置](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/lib/store/settings.ts#L277)）；开启后也不会自动离开测验、互动和项目页 | O1-21 改着做：按 ADR-0024 默认自动进入下一步，但停在本步有题、有可操作课件和“完成学习”之前 |
| [lib/playback/auto-resume.ts](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/lib/playback/auto-resume.ts)、[close-session.ts](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/lib/chat/pi/tools/close-session.ts) | 提问时保存位置，回来后重播被打断的那一句；问答由模型调用 `close_session` 结束后，才倒计时自动续播 | O1-21 改着做：提问时暂停，问答结束显示“继续讲解”，由学员决定续播（红线 7） |
| [components/chat/lecture-notes-view.tsx](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/components/chat/lecture-notes-view.tsx) | 讲解词清单：整节课的讲解按页列出，当前句高亮，点击跳到那一句 | O1-21 按步跳，O1-23 细到句 |
| [presentation-speech-overlay.tsx](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/components/roundtable/presentation-speech-overlay.tsx)、[audio-indicator.tsx](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/components/roundtable/audio-indicator.tsx) | 讲解气泡带头像和四条音频条，分“生成中”和“播放中”两种状态；点击气泡暂停或继续 | O1-21、O1-24 照做。我们的朗读是现场合成的，更需要显示加载状态 |
| [page-rail.tsx 的 `isTextEntryTarget`](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/components/stage/page-rail.tsx#L20)、[键盘处理](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/components/edit/PlaybackChromeRoot.tsx#L1758) | 空格播放或暂停；焦点在输入框、下拉框或滑块上时快捷键不响应 | O1-21 照做（容量课件用的是原生滑块） |
| [templates/slide-actions/system.md](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/packages/@openmaic/generation/templates/slide-actions/system.md) | 讲解脚本规则：先指再说；只能用给定的元素 ID；全程一位老师的口吻；只有第一页问候 | O1-23 提示词照做 |
| [snippets/speech-tts-readability.md](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/packages/@openmaic/generation/snippets/speech-tts-readability.md) | 讲解同时用于朗读和字幕：不写公式和代码记号，箭头、比较符号和单位说成话 | O1-23 提示词照做 |
| [templates/diagram-content/system.md](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/packages/@openmaic/generation/templates/diagram-content/system.md)、[templates/interactive-actions/system.md](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/packages/@openmaic/generation/templates/interactive-actions/system.md#L82-L88) | 流程图组件：数据是节点、连线和展开顺序。讲解逐个展开节点，展开放在讲它的那句之前；展开一个节点时它之前的都显示；学员已翻到的位置不被讲解拉回；未知目标不响应 | O1-23 在自研的流程图和时序图上照做（ADR-0027）；O1-25 照做组件的消息约定 |
| [snippets/interactive-observation.md](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/packages/@openmaic/generation/snippets/interactive-observation.md) | 互动组件公开当前状态：一句摘要加状态 JSON | O1-25 照做，审课和课堂问答都读它 |
| [lib/audio/narration-tts.ts](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/lib/audio/narration-tts.ts) | 每句讲解一段音频，随课程一起生成 | O1-23 改着做：按句现场合成，播放时预取下一句 |
| [lib/playback/action-navigation.ts](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/lib/playback/action-navigation.ts#L16-L23) | 互动组件动作之后不能跳句，因为 iframe 里的状态无法重建 | O1-23 改进：画面状态由“当前第几句”算出；O1-25 跳句时先重置组件，再重放到目标句 |

### 不做

| OpenMAIC 文件 | 原因 |
| --- | --- |
| [scene-generator.ts 的 `processActions`](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/packages/@openmaic/generation/src/scene-generator.ts#L1992-L2043) | 无效的聚光 ID 会被改指第一个元素，激光笔的 ID 不校验。我们校验不通过就不高亮（ADR-0024） |
| [SpotlightOverlay.tsx](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/packages/@openmaic/renderer/src/effects/SpotlightOverlay.tsx)、[LaserOverlay.tsx](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/packages/@openmaic/renderer/src/effects/LaserOverlay.tsx) | 聚光（压暗其余部分）和激光笔两种强调，是给整页幻灯片用的。我们的图最多 10 个节点，逐个展开加高亮当前节点就够了 |
| [templates/slide-content/system.md](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/packages/@openmaic/generation/templates/slide-content/system.md) | 自由排版的幻灯片：元素绝对定位，靠文字宽高估算表排版，成本高；我们的结构化图示已经够用 |
| [lib/playback/cursor.ts](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/lib/playback/cursor.ts)、[action-resume.ts](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/lib/playback/action-resume.ts) | 进度只存在浏览器本地。主页显示步数需要服务端记录（O1-26） |
| [components/roundtable/index.tsx](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/components/roundtable/index.tsx) 的讨论 | 多角色圆桌讨论，O1-01 已决定不增加角色 |
| [lib/chat/pi/tools/classroom-actions.ts](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/lib/chat/pi/tools/classroom-actions.ts) | 讲课脚本从不生成白板动作，白板只由问答中的 Agent 调用工具来画，需要 Agent 工具循环（architecture.md 第 8 节） |
| [templates/code-content/system.md](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/packages/@openmaic/generation/templates/code-content/system.md) | 代码练习组件从公共 CDN 加载 Python 运行环境，ADR-0026 不允许加载外部资源 |

## 整体上不要从 OpenMAIC 引入的东西

- 通用 Agent 框架或工具调用循环（pi-agent-core、LangChain、CopilotKit 等）
- 代码执行沙箱（e2b）、浏览器端数据存储（Dexie / IndexedDB）
- 内部 package（`@openmaic/*`）、monorepo 结构、构建前同步脚本
- 模型槽位、按功能配置不同服务商的配置系统
- 白板、多角色圆桌、幻灯片编辑、PPT 和视频导出等与面试无关的功能（课堂可借鉴的部分见上文“课堂”一节）
- i18n 框架（本项目首版只有中文界面）

## 如果确实要看或移植

- 查看文件：`gh api "repos/THU-MAIC/OpenMAIC/contents/<path>?ref=a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb" --jq .content | base64 -d`
- 只借鉴第一张表的“唯一值得借鉴的点”，以及“课堂”一节列为照做或改着做的内容。要借鉴其他内容，先在 PR 中说明理由。
- 复制了实质性代码时，在文件头注明来源，并在 PR 描述中写明：

```ts
/**
 * Adapted from THU-MAIC/OpenMAIC (MIT License)
 * https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/<path>
 * Copyright (c) THU-MAIC contributors. Modified for PrepLoop.
 */
```
