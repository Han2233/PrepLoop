# PrepLoop 面试练习室

AI 面试练习 Web 应用，把面试前学习、模拟面试、录音复盘和针对性补强连成一个闭环。

> 项目开发中，以下功能正在逐步实现。

## 功能

- **面试前准备**：根据简历和岗位描述生成技能清单，标出待验证和薄弱的知识点，点击即可进入对应短课。
- **模拟面试**：根据简历和岗位出题，支持语音或文字回答，并根据回答追问项目细节和专业知识。
- **录音复盘**：上传面试录音，转写校对后逐题分析；每条反馈都能定位到原话、录音位置和参考资料。
- **针对性补强**：知识缺口进入互动短课，表达不清引导重新回答，复测后并排对比前后回答。

首版支持后端开发和 AI 应用开发岗位。

## 本地运行

前置条件：Node.js 22、pnpm 10、PostgreSQL 17（可用 Docker 启动）。

```bash
pnpm install
cp .env.example .env.local     # Windows PowerShell: Copy-Item .env.example .env.local
pnpm dev                       # http://localhost:3000
```

默认使用离线的模拟模型，无需 API key。要调用真实模型，在 `.env.local` 中设置 `AI_PROVIDER=deepseek` 和 `DEEPSEEK_API_KEY`。

启动数据库并应用迁移：

```bash
pnpm db:up
pnpm db:migrate
```

## 常用命令

| 命令 | 作用 |
| --- | --- |
| `pnpm dev` | 本地开发 |
| `pnpm build` / `pnpm start` | 生产构建与运行 |
| `pnpm check` | 格式检查、lint、类型检查和测试 |
| `pnpm test` | 运行测试 |
| `pnpm db:generate` / `pnpm db:migrate` | 生成与应用数据库迁移 |
