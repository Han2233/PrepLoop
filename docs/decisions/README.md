# 架构决策记录（ADR）

记录影响架构、技术选型、数据模型、实验设置或对背景资料有不同解释的决定。小的实现选择写在 PR 描述里即可。

## 什么时候必须写 ADR

- 新增或替换框架、数据库、认证库、模型/语音服务商等重要依赖
- 改变 architecture.md 中的分层、核心流程或 data-model.md 中的不变量
- 偏离或重新解释 `docs/background/` 中的需求
- 实验冻结后修改冻结清单中的任何项
- 放宽 ESLint 分层规则或 AGENTS.md 中的约束

## 流程

1. 复制 [0000-template.md](0000-template.md)，编号取下一个四位数，文件名用英文短横线描述。
2. 状态写“提议”，随实现 PR 一起提交；组员审核合并后改为“已接受”。
3. 被替代的 ADR 不删除，状态改为“已被 ADR-XXXX 替代”。

## 索引

| 编号 | 标题 | 状态 |
| --- | --- | --- |
| [0001](0001-greenfield-with-openmaic-reference.md) | 新建项目，OpenMAIC 仅作参考 | 已接受 |
| [0002](0002-tech-stack.md) | 技术栈与工程约定 | 已接受，课程图示见 0027 |
| [0003](0003-llm-deepseek.md) | 大模型使用 DeepSeek，官方 openai SDK 直连 | 已接受 |
| [0004](0004-pglite-database-tests.md) | 数据库集成测试使用 PGlite | 已接受 |
| [0005](0005-development-registration.md) | 开发阶段使用邮箱与密码自助注册 | 已接受 |
| [0006](0006-interview-question-generation.md) | 岗位题库辅助面试官自主出题 | 已接受 |
| [0007](0007-project-document-text.md) | 在本地提取项目资料的文字并保留原文件 | 已接受 |
| [0008](0008-demonstrated-skill-status.md) | 首次回答提供正向证据时显示「已展现」 | 已接受 |
| [0009](0009-interview-settings.md) | 个人练习可配置主问题数与追问上限 | 已接受 |
| [0010](0010-speech-provider-trial.md) | 中文面试的录音转写与播题试验 | 模型选型已被 ADR-0011 替代 |
| [0011](0011-bailian-qwen-audio.md) | 百炼北京区录音转写与面试播题模型 | 已接受 |
| [0012](0012-interview-narration-settings.md) | 按账号保存面试官朗读偏好 | 已接受 |
| [0013](0013-lesson-generation.md) | 可追溯的短课生成与服务端图示 | 已接受，HTML 互动组件见 0026，关系图见 0027 |
| [0014](0014-review-supplements.md) | 单条反馈的事后补充与来源追溯 | 已接受 |
| [0015](0015-open-role-preparation.md) | 对话式入口、项目专属准备路线与开放岗位 | 已接受 |
| [0016](0016-review-demonstration.md) | 允许用可复算的反例核验知识错误 | 已接受 |
| [0017](0017-goal-first-learning.md) | 面试前先确定练习，再匹配资料和审课 | 已接受，教学顺序见 0018 |
| [0018](0018-reading-first-classroom.md) | 课堂默认讲解，练习可选，答偏先给线索 | 已接受 |
| [0019](0019-lesson-independent-judgment.md) | 先确定本课要学员做的判断，再决定是否出题 | 已接受 |
| [0020](0020-interactive-lesson-visuals.md) | 学员可以改变条件的课程图示 | 已接受实施，效果待评审；“模型不能提供脚本”已被 0026 替代 |
| [0021](0021-personal-interview-materials.md) | 私人面经整理与按学习目标选用 | 已接受 |
| [0022](0022-lesson-source-selection.md) | 按本课判断从公开岗位库选教学资料 | 已接受 |
| [0023](0023-personal-deepseek-keys.md) | 网站按登录账户使用个人 DeepSeek API Key | 已接受 |
| [0024](0024-visual-refresh-and-stage-classroom.md) | 放开视觉风格限制，课堂改为舞台式播放 | 已接受 |
| [0025](0025-publish-lessons-with-review-notes.md) | 已讲到全部路线要求的短课带审课备注发布 | 已接受 |
| [0026](0026-model-generated-html-widgets.md) | 短课可以使用模型生成的 HTML 互动组件 | 已接受 |
| [0027](0027-own-flow-and-sequence-diagrams.md) | 课程关系图改用自研的流程图和时序图 | 已接受 |
| [0028](0028-ranked-review-actions.md) | 复盘后的行动建议合并、由学习规划排序，并随复测关闭 | 已接受 |
| [0029](0029-practice-continuity.md) | 从准备目标接着学、练一题和查看进步 | 已接受 |
| [0030](0030-guided-practice.md) | 区分单题提示与独立模拟作答 | 已接受实施，待本地验收 |
| [0031](0031-project-navigation.md) | 按当前任务组织项目页面和后续练习 | 已接受实施，待个人试用 |
| [0032](0032-project-practice-scope.md) | 按项目路线和资料版本决定练习范围 | 已接受实施，待个人试用 |
| [0033](0033-interview-coverage-and-review.md) | 按岗位职责安排主问题，按实际问答复核结论 | 已实施，待个人试用 |
| [0034](0034-progressive-preparation.md) | 按岗位职责分批发布面试准备内容 | 已实施，待个人试用 |
| [0035](0035-interview-sessions.md) | 按面试类型组织问答，依据实际作答记录进度 | 已实施，待个人试用 |
| [0036](0036-conversational-interviews.md) | 单次提问范围、预备题、候选人反问和现场材料 | 已实施，待个人试用 |
| [0037](0037-interview-quality-and-recovery.md) | 模拟面试的出题恢复、复练和逐题复盘 | 已实施，待真人体验验收 |
| [0038](0038-growing-interview-practice.md) | 按岗位补题、核对追问和复盘依据 | 已实施，待真人体验验收 |
| [0039](0039-internet-careers.md) | 互联网岗位范围、个人题库和最近补题 | 已实施，待个人体验 |
| [0040](0040-interview-depth.md) | 公共考点、递进追问和个人面经模拟 | 已实施，待内容复核和真人体验 |
| [0041](0041-progressive-generation.md) | 等待期间提供已核对内容、并行生成与失败恢复 | 已实施，待内容复核和真人体验 |
| [0042](0042-interview-depth-and-verification.md) | 候补主问、岗位基础、题库维护和分步核验 | 已实施，待真人体验 |
| [0043](0043-ai-reliability.md) | 短课超时与续写、答疑上下文、复盘过程归因和测评 | 已实施，待真人体验 |
| [0044](0044-lesson-audits-and-review-recovery.md) | 短课审稿范围与长复盘按题续跑 | 已实施，待跨岗位盲看与真人验收 |
| [0045](0045-lesson-checks-and-review-scope.md) | 短课逐项复核、面试评价范围与复盘调度 | 已实施，待人工复核 |
| [0046](0046-lesson-delivery-and-review.md) | 短课逐项审查、按要求复盘和提前交付 | 分支试验，待盲看和放量验收 |
| [0047](0047-lesson-evidence-and-verification.md) | 短课依据、可复算示例、口播与反例核验 | 分支试验，保持整审，待质量与性能验收 |
| [0048](0048-lesson-practice-and-audit.md) | 原题自测、独立出题、整审补交和可恢复审核 | 分支试验，未替换默认审核 |
| [0049](0049-v2-general-studio.md) | PrepLoop v2.0 通用互联网面试工作室架构转向 | 提议 |
| [0050](0050-v2-real-model-engines.md) | 面向真实 DeepSeek 思考模型重构 v2 三大核心引擎 | 提议 |
