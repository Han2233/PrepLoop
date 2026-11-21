# PrepLoop 面试练习室

AI 面试练习 Web 应用，把面试前学习、模拟面试、录音复盘和针对性补强连成一个闭环。

> 项目开发中，以下功能正在逐步实现。

## 功能

- **准备项目与资料**：为目标岗位新建项目，分别保存简历和岗位描述。可以粘贴文字或上传带文字的 PDF、DOCX，查看任一历史版本，也可以下载该版本的原文件。
- **面试准备清单**按优先级列出值得练习的技能和具体练习建议。每条建议都能打开对应版本的简历或岗位描述，定位到原文。
- **技能学习**可从清单点击技能名称进入，查看练习建议、延伸阅读和已有的回答与学习记录。简历或岗位要求提到的技能先显示“待验证”。有经核验的正向回答证据时，清单显示“已展现”并附上回答原话。
- **文字模拟面试**从项目主页开始。打开“面试设置”可调整新场次的主问题数和每题最多追问几次。面试官可以围绕岗位知识、简历和你的回答出题与追问。刷新或离开后，可从项目页或面试记录继续；结束后可查看本场问答。
- **录音复盘**：上传面试录音，转写校对后逐题分析；每条反馈都能定位到原话、录音位置和参考资料。
- **复盘后的行动建议**按针对性学习、重新回答、补充经历和澄清分组。在“学习空间”可以查看具体建议，点回报告核对回答原话。

首版支持后端开发和 AI 应用开发岗位。

## 本地运行

前置条件：Node.js 22、pnpm 10、PostgreSQL 17（可用 Docker 启动）。

```bash
pnpm install
cp .env.example .env.local     # Windows PowerShell: Copy-Item .env.example .env.local
```

运行下面的命令生成本机的登录签名密钥，将输出保存为 `.env.local` 中的 `BETTER_AUTH_SECRET`。`BETTER_AUTH_URL` 填写浏览器访问应用的地址，默认是 `http://localhost:3000`。

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

使用 Docker 时，运行 `pnpm db:up` 启动 PostgreSQL。`.env.example` 中的 `DATABASE_URL` 与该容器的默认配置匹配。使用本机 PostgreSQL 17 时，启动数据库服务，创建应用数据库，并将 `.env.local` 中的 `DATABASE_URL` 设置为有权在该库创建表的用户连接串。

数据库就绪后，应用迁移并启动开发服务器。

```bash
pnpm db:migrate
pnpm dev                       # http://localhost:3000
```

另开一个终端运行 `pnpm worker`，让后台进程使用同一数据库并处理准备清单、面试出题与追问、复盘和录音转写。按 Ctrl+C 可让进程处理完当前任务后退出。

从首页选择“查看我的账户”，在登录页选择“注册账户”，填写邮箱和密码。注册成功后会进入账户页。顶栏可以打开项目、学习空间和面试记录，账户页可以退出登录。

在顶栏选择“项目”，点击“新建项目”，填写名称并选定岗位方向。进入项目后分别添加简历和岗位描述。单份文件最多 5 MiB，正文最多 10 万个字符。扫描件或图片可改用粘贴文字。每次更新生成一个新版本，点击“版本记录”中的条目可查看当时的正文。

在项目主页点击“生成准备清单”，完成后展开“查看依据”，可以对照每项建议引用的原文。更新资料后，可以按新版本再次生成。默认使用离线模拟，清单会标明来源。如需在线生成，在启动 worker 的进程环境中提供 `AI_PROVIDER=deepseek` 和 `DEEPSEEK_API_KEY`。

运行 `pnpm dev` 后，可打开 [组件展示页](http://localhost:3000/dev/ui) 对照浅色、深色和窄屏布局，试用原话定位、状态切换和表单控件。这是开发预览，生产环境会返回 404。

本地开发默认开放注册，生产模式默认关闭。需要在预览环境开放注册时，在服务端设置 `AUTH_ALLOW_SIGNUP=true`。已有账户在两种模式下都可以登录。

录音保存在 `STORAGE_DIR` 指定的私有目录，默认是 `./.data/storage`。录音接口接受 MP3、M4A、WAV、Ogg、WebM 和 FLAC，默认每个文件最多 128 MiB。可通过 `MEDIA_MAX_UPLOAD_BYTES` 调整字节上限。

从项目主页进入「上传录音」并确认授权。上传完成后可关闭页面，通过「面试记录」查看转写和原始录音。worker 需要能运行 `ffmpeg` 来转换压缩格式或多声道录音，也可用 `FFMPEG_PATH` 指定可执行文件路径。标准 16 kHz 单声道 PCM WAV 可直接转写。转换后的 WAV 同样受文件大小上限约束。

也可以在 `.env.local` 设置 `DEV_SEED_EMAIL` 和 `DEV_SEED_PASSWORD`，运行 `pnpm db:seed` 创建本地开发账户。重复运行会保留已有账户的密码。

默认使用离线模拟模型。验证真实接口时，在当前进程的环境中提供 `AI_PROVIDER=deepseek` 和 `DEEPSEEK_API_KEY`。运行 `pnpm smoke:deepseek` 可检查结构化输出，运行 `pnpm smoke:deepseek --stream` 可检查流式回复。两条命令都使用合成短消息，并显示用量和估算费用。

运行 `pnpm test` 时，每个数据库测试会创建独立的内存 PostgreSQL、应用仓库中的迁移，并在结束后关闭。仅运行测试可跳过本地数据库配置。

## 常用命令

| 命令 | 作用 |
| --- | --- |
| `pnpm dev` | 本地开发 |
| `pnpm worker` | 启动后台任务进程 |
| `pnpm build` / `pnpm start` | 生产构建与运行 |
| `pnpm content:check` | 校验岗位配置中的技能、问题、评价要点及其引用，并打印各岗位摘要 |
| `pnpm check` | 格式检查、lint、类型检查、岗位内容校验和测试 |
| `pnpm test` | 运行测试 |
| `pnpm test:jobs:postgres` | 在已迁移的 PostgreSQL 上用两个独立连接验证任务认领和恢复，结束时清理本次测试记录 |
| `pnpm db:generate` / `pnpm db:migrate` | 生成与应用数据库迁移 |
