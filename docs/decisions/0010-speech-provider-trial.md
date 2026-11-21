# ADR-0010 中文面试的录音转写与播题试验

- 状态：模型选型已被 [ADR-0011](0011-bailian-qwen-audio.md) 替代。下文保留首轮试验记录。
- 日期：2026-11-21
- 相关：M4-01、[语音服务待决项](../open-questions.md)

## 决定

负责人确认首版录音转写采用百炼北京区 Paraformer-v2。Qwen3-TTS-Flash 已用 Cherry 生成播题样例。其他候选一并记录，播题服务与默认音色留待后续确认。三个异步任务都完成了，返回的 14 个转写片段都有起止时间。两段录音分出了两个人，一段把两人都标成了同一个人。站内录制的单题回答可以沿用面试流程已知的发言角色。外部录音的说话人编号需要用户核对，再把发言当作候选人的评价证据。

百炼在这批音频的英语术语命中率略低于两个本地候选。选用它转写是因为接口能完成异步转写与分段，按量价格低，首版也无需自行部署语音模型。网站正式接入在 M4-02、M4-03。

## 同一批真人录音的结果

采用 ASCEND 的三段真实中英混合技术对话，总计 123.85 秒，含 27 段有说话人标注的发言。样本覆盖连续英文、中文中穿插术语、抢话和短回应。录音来自公开对话语料，真实招聘面试、多人会议、弱网麦克风的表现有待单独验证。

每格前一项是预选术语命中数，后一项是说话人归属正确的参考发言数。

| 同一份 WAV | 时长 | 百炼 Paraformer-v2 | 本地 SenseVoice Small | 本地 Paraformer |
| --- | ---: | --- | --- | --- |
| 棋类 AI 与搜索 | 40.28 秒 | 2/5，4/7 | 4/5，4/7 | 4/5，4/7 |
| 编程语言问答 | 38.38 秒 | 5/6，8/8 | 6/6，7/8 | 6/6，7/8 |
| 数据处理与建模 | 45.19 秒 | 8/10，12/12 | 6/10，12/12 | 6/10，12/12 |
| **合计** | **123.85 秒** | **15/21，24/27** | **16/21，23/27** | **16/21，23/27** |
| 有起止时间的返回片段 | | 14/14，服务返回的句段 | 26/26，本地按说话人切段 | 26/26，同一套切段 |

- 百炼在编程语言对话中把 Python 写成了 pthon；数据建模那段识别出了 Python 和 optimization。三个模型都漏了棋类对话里的 AlphaGo。遇到这类错误，用户需要能回听和更正原话。
- 百炼即使指定两位说话人，棋类对话仍然只返回一个编号。该段的 4/7 是其中一个人的发言刚好被正确归组。输出的毫秒字段表示句段起止，不能据此宣称已测得逐字定位精度。
- 两个本地候选通过 sherpa-onnx 在 CPU 上运行，使用不同的 int8 识别模型，搭配相同的 pyannote segmentation 3.0、中文 3D-Speaker ERes2Net 声纹模型和双人聚类。无需支付云调用费，部署与计算资源另计。本地 Paraformer 有一小段输出为空，按原样计入。

### 计分与样本来源

先按技术主题挑选录音，再根据原语料的文字和说话人标注确定参考项。每个词在每段中最多计一次，按可接受的大小写、空格及预设别名匹配。术语命中不等于整段文字准确率。对每段参考发言，预测说话人需唯一领先且覆盖其过半时长。最后在本段录音内选择最优的一对一说话人编号映射。未覆盖、无标签及并列都计入分母。此指标不度量实际身份或候选人角色，也不是按时长算的 DER。

原始语料为 Holy Lovenia 等人的 ASCEND（LREC 2022）。使用固定版本中 technology 主题、文件名带有以下 L 编号的发言，根据原始起点拼回单声道 16 kHz PCM，保留停顿，重叠采样取平均。派生音频沿用 CC BY-SA 4.0。公开试跑资料与正式评测集分开存放。[论文与作者](https://aclanthology.org/2022.lrec-1.788/) · [数据版本](https://huggingface.co/datasets/CAiRE/ASCEND/tree/737e9800ae31be9932ba8464c80366559bd28424) · [许可](https://creativecommons.org/licenses/by-sa/4.0/)

| 本地样本名 | 原始 L 编号（含两端） | 预先确定的术语 |
| --- | --- | --- |
| board-ai | 14742–14753 | algorithm, policy, deep learning, AlphaGo, simulation |
| languages | 15717–15737 | programming language, C++, Java, Python, data processing, data cleaning |
| data-models | 22608–22630 | data processing, big data, data set, cleaning, model, optimization, AI, Python, neural network, deep learning |

## 播题与价格

用同一道中文题测试「如果 Redis 缓存失效，大量请求同时打到 MySQL，你会如何保护数据库？」。百炼 Qwen3-TTS-Flash（Cherry）实际返回 6.64 秒、24 kHz 的单声道 WAV。实测返回头带流式占位长度，下载后根据实际 PCM 字节数修正，保留原始音频采样。本地 SenseVoice 回听转写复原了中文句子，两个技术名词写成 readdis 和 mysqR；听感及英语读音留给负责人试听。macOS 普通话 Tingting 用同一句生成了 7.11 秒的本地对照，适合开发机试听。浏览器的系统音色随平台而异。

### 播题音色候选（待挑）

以下四种音色均可用普通话和英语播报。表内是百炼提供的示例录音，Cherry 另有上文记录的 PrepLoop 实测样例。[官方音色表](https://help.aliyun.com/zh/model-studio/qwen-tts-voice-list)

| 音色 | 声音特点 | 官方试听 |
| --- | --- | --- |
| Cherry（芊悦） | 明快、亲切的女声 | [听 Cherry](https://help-static-aliyun-doc.aliyuncs.com/file-manage-files/zh-CN/20250211/tixcef/cherry.wav) |
| Maia（四月） | 语气温和的女声 | [听 Maia](https://help-static-aliyun-doc.aliyuncs.com/file-manage-files/zh-CN/20251120/fewawx/Maia.wav) |
| Andre（安德雷） | 自然、沉稳的男声 | [听 Andre](https://help-static-aliyun-doc.aliyuncs.com/file-manage-files/zh-CN/20251120/hhfogy/Andre.wav) |
| Neil（阿闻） | 咬字清晰、带新闻播报感的男声 | [听 Neil](https://help-static-aliyun-doc.aliyuncs.com/file-manage-files/zh-CN/20251120/ucmfkt/Neil.wav) |

### 试跑成本

| 候选 | 试验情况 | 挂牌价格（2026-11-21） |
| --- | --- | --- |
| 百炼北京区 | 三份录音及一条播题均已实测 | ASR ¥0.00008/秒，30 分钟 ¥0.144。北京区该模型每月 36,000 秒免费额度。TTS ¥0.8/万计费字符，本条不足 ¥0.01。此处按标价估算，实际扣费以账单为准。[官方定价](https://help.aliyun.com/zh/model-studio/model-pricing) |
| Azure Speech 东亚 | 备选。批量识别与合成接口经过模拟响应验证，没有真实调用，音质、术语、分人和时间戳效果均未知 | S1 批量识别 US$0.18/小时，标准神经语音 US$15/百万字符。F0 不支持批量识别。[定价](https://azure.microsoft.com/en-us/pricing/details/speech/) · [地区零售价](https://prices.azure.com/api/retail/prices?%24filter=armRegionName%20eq%20%27eastasia%27%20and%20%28meterName%20eq%20%27S1%20Speech%20to%20Text%20Batch%27%20or%20meterName%20eq%20%27S1%20Neural%20Text%20To%20Speech%20Characters%27%29) |

## 复跑

在进程环境中提供 DASHSCOPE_API_KEY。控制台给出业务空间专属域名时，提供其中的 DASHSCOPE_WORKSPACE_ID。测试请求只使用目标模型权限。submit-file 通过百炼的临时私有上传获取 OSS 资源，支持不具备公网 URL 的本地 WAV。[临时上传](https://help.aliyun.com/zh/model-studio/get-temporary-file-url) · [录音识别](https://help.aliyun.com/zh/model-studio/paraformer-recorded-speech-recognition-restful-api)

~~~sh
pnpm smoke:speech submit-file aliyun board-ai .data/speech-trials/board-ai/dialogue.wav
pnpm smoke:speech collect aliyun board-ai
pnpm smoke:speech compare .data/speech-trials/board-ai/reference.json .data/speech-trials/board-ai/aliyun/segments.json
pnpm smoke:speech tts aliyun cloud-voice
~~~

提交成功后会保存任务 ID；处理中可再次 collect。若提交时网络中断且无法确定远端状态，工具会保留占位文件以防重复付费。已知任务 ID 可作为 collect 的第三个参数恢复。替换样本名即可测试其他录音。需要新跑时使用新的样本名，避免覆盖原结果。参考 JSON 的 terms 是术语别名数组，turns 是带 speaker、startMs、endMs 的人工参考发言。密钥只走进程环境，音频与逐句结果留在被 Git 忽略的本地目录。
