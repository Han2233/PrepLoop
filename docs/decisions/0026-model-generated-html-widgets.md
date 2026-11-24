# ADR-0026：短课可以使用模型生成的 HTML 互动组件

- 状态：已接受（项目负责人决定）
- 日期：2026-11-24
- 相关：O1-23、O1-25、[ADR-0013](0013-lesson-generation.md)、[ADR-0020](0020-interactive-lesson-visuals.md)、[ADR-0024](0024-visual-refresh-and-stage-classroom.md)、[OpenMAIC 参考说明](../openmaic-reference.md#课堂)

## 背景

ADR-0013 规定课程只保存带类型的图示数据：模型提供文字、关系或数据，项目组件负责渲染。ADR-0020 规定互动课件只有程序定义的两种情境，模型不能提供脚本、公式或事件处理器。这两条限制写成后，负责人没有审核。

OpenMAIC 的互动页由模型写一份完整的 HTML 页面，放在 iframe 里运行；课堂播放器通过消息让它展开节点、高亮元素或设置状态（[流程图组件](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/packages/@openmaic/generation/templates/diagram-content/system.md)、[讲解动作](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/packages/@openmaic/generation/templates/interactive-actions/system.md)）。负责人决定短课也这样做：现有图示类型表达不了的互动，例如调参数看结果、逐步演示算法或协议，由模型直接生成。

## 决定

### 1. 允许模型生成 HTML 互动组件

短课的步骤可以带一个由模型生成的完整 HTML 组件。ADR-0013 中“项目组件负责渲染”、ADR-0020 中“模型不能提供脚本”的限制不适用于这类组件。现有图示类型和 ADR-0020 的两种程序课件继续使用；流程图、时序图用 ADR-0027 的结构化图示，讲解同步见 O1-23。

### 2. 隔离运行

- 组件在沙箱 iframe 中运行，只开放脚本（`sandbox="allow-scripts"`，不加 `allow-same-origin`）。组件读不到网站的 cookie、本地存储和页面内容，不能弹窗、提交表单或让网站页面跳转。
- 内容安全策略禁止联网（`connect-src 'none'`）。脚本、样式、图片和字体只能内联或用 data URI，不从外部加载。以后需要第三方库时，由本站提供固定版本，不从公共 CDN 加载。
- 课堂与组件只通过 `postMessage` 通信。课堂发送展开、高亮、注释、设置状态等命令；组件回报已就绪和当前状态（一句摘要加状态 JSON，参照 OpenMAIC 的 [observation 约定](https://github.com/THU-MAIC/OpenMAIC/blob/a2aeffcec2f40ed3141bdb8fefa67b33d6ac48fb/packages/@openmaic/generation/snippets/interactive-observation.md)）。课堂只接受来自该 iframe 的消息，并用 zod 校验。组件不调用网站接口；学员的操作不写入业务数据，和 ADR-0020 一样只作用于眼前的示范。

### 3. 校验、审课和退回

- 组件由单独一次模型调用生成。保存前，程序检查大小上限、文档结构，以及内嵌配置是否符合该类组件的 zod schema；含外部地址、页面跳转或表单的组件直接拒绝（红线 7）。运行时由沙箱和内容安全策略兜底。
- 组件和课程其余部分一起审课。审课读组件配置和组件声明的初始状态，核对图注、正文和口播。服务端不运行组件，组件里的计算是否正确，程序无法逐项复算；结论依赖精确数字时，优先用 ADR-0020 的程序课件或数值图。
- 组件生成失败、校验或审课不通过时，这一步不带组件，退回静态图示或正文，课程照常发布。浏览器里组件没有按时回报就绪时，同样显示静态内容。
- 组件随课程内容保存，记录生成它的模型和 PromptRef（红线 5）。旧课程不受影响。

### 4. 界面

- 课堂把当前主题的颜色变量注入组件，提示词要求组件只用这些变量，组件外放浅色底板。ESLint 的设计变量规则只检查项目代码，不检查组件内容，规则本身不放宽。
- 组件能用键盘操作，390px 宽可用，并带一句文字说明，供读屏和静态退回使用。

### 5. 不变的约束

大模型只用 DeepSeek，经 `src/server/ai/` 适配层调用（ADR-0003）。测试用 FakeLLM 和固定的组件样例，不访问外网。

## 考虑过的其他方案

| 方案 | 优点 | 缺点 |
| --- | --- | --- |
| 维持 ADR-0020，只增加程序定义的课件类型 | 数字可以复算，安全面最小 | 每种互动都要写代码，跟不上教学需要；与负责人意图不符 |
| 模型生成 HTML，直接插入网站页面 | 实现最简单 | 模型写的脚本能读写网站页面和登录状态，不可接受 |
| 模型生成 HTML，在沙箱 iframe 中运行（采纳） | 互动形式不受限；隔离后碰不到网站、账户和网络 | 计算正确性只能靠审课核对；生成更慢，输出更长 |

## 影响

- ADR-0013、ADR-0020 的状态注明相关限制已被本 ADR 替代，原文保留。
- O1-25 实施时新增图示类型，更新 data-model.md、glossary.md 和 architecture.md 9.5。
- [OpenMAIC 参考说明](../openmaic-reference.md#课堂)把流程图组件和互动页的消息约定列为照做。
- 每节课的生成时间和 token 用量会增加，费用记在学员自己的 DeepSeek Key 上（ADR-0023）。组件是否帮助理解，在 M7-05 试用中观察。
