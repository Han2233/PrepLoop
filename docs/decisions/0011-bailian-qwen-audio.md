# ADR-0011 百炼北京区录音转写与面试播题模型

- 状态：模型选型已接受。后续音色选择见 [ADR-0012](0012-interview-narration-settings.md)。
- 日期：2026-11-21
- 相关任务：M4-01、M4-02、M4-03

## 背景与决定

首轮在中文夹杂英语术语的真人对话上验证了百炼的文件转写接口，比较了费用、分人和时间信息。负责人随后决定优先用阿里当前一代的语音模型。首轮测量保留在 [ADR-0010](0010-speech-provider-trial.md)。

- 面试录音和站内短回答统一调用 `qwen-audio-3.1-asr-flash-filetrans`。私有上传和异步提交使用同一模型 ID。面试录音开启说话人分离，站内短回答沿用已知角色。已提交的异步任务继续按原 ID 取结果。[录音文件识别 API](https://help.aliyun.com/zh/model-studio/qwen-audio-asr-filetrans-http-api)
- 播题试听使用 `qwen-audio-3.1-tts-plus`。Plus 侧重自然度与音质，适合整道题生成后播放。采用百炼语音合成 HTTP 接口，生成 24 kHz WAV。[模型说明](https://help.aliyun.com/zh/model-studio/qwen-audio-3-1-tts-plus) · [语音合成 API](https://help.aliyun.com/zh/model-studio/qwen-audio-tts-http-api)

## 同一批录音的结果

三段 ASCEND 公开双人录音、参考文本和英文术语匹配方法沿用首轮。下表的说话人归属按参考发言统计，时间戳按服务商返回的句段统计。样本出处与许可见 [首轮记录](0010-speech-provider-trial.md)。

| 样本 | 英文术语命中（旧 → 新） | 发言的说话人归属正确（旧 → 新） | 新模型分出的说话人数 | 新模型有起止时间的句段 |
| --- | --- | --- | --- | --- |
| board-ai | 2/5 → 4/5 | 4/7 → 4/7 | 1 | 6/6 |
| languages | 5/6 → 6/6 | 8/8 → 8/8 | 2 | 8/8 |
| data-models | 8/10 → 10/10 | 12/12 → 11/12 | 2 | 9/9 |
| 合计 | 15/21 → 20/21 | 24/27 → 23/27 | | 23/23 |

board-ai 中两位说话人仍被合并为一位。外部录音在进入复盘前继续由用户核对角色。另用 67.96 秒的后端模拟问答走网站共用的转写适配器，得到 16 个带起止时间的句段和两个说话人标签。

## 播题试听

试听题沿用「如果 Redis 缓存失效，大量请求同时打到 MySQL，你会如何保护数据库？」。四种候选音色均已实际生成这道题。用站内短回答的转写路径回听龙安灵心样例，返回一句带时间的文本，中文题意与 Redis、MySQL 均正确。发音和听感仍交由试听者判断。

| 候选音色 | 试听脚本使用的音色 ID | 实际音频长度 |
| --- | --- | --- |
| 龙安灵心 | `longanlingxin_v3.1` | 5.92 秒 |
| 许南川 | `xunanchuan_v3.1` | 7.44 秒 |
| 龙安欢 | `longanhuan_v3.1` | 6.08 秒 |
| 龙安风悦 | `longanfengyue_v3.1` | 6.40 秒 |

以上为此模型的系统音色。可用冒烟脚本复现试听。后续网页播题接入方式见 [ADR-0012](0012-interview-narration-settings.md)。[百炼音色表](https://help.aliyun.com/zh/model-studio/qwen-audio-tts-voice-list)

~~~sh
pnpm smoke:speech tts aliyun interview-voice-sample xunanchuan_v3.1
~~~
