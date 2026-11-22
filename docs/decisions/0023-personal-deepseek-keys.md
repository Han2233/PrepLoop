# ADR-0023 网站按登录账户使用个人 DeepSeek API Key

已接受 · 2026-11-22 · O1-13。共用网站的成员分别承担自己的模型调用费用。开发、试用和正式用户使用相同的设置入口。

在「我的账户」填写 Key。服务端先用固定短消息向 DeepSeek 官方 Chat Completions 接口验证，最多生成一个 token，按实际用量记入该账户的调用记录。成功才替换已保存的 Key。设置页回显末四位，也能移除凭据。[DeepSeek 接口说明](https://api-docs.deepseek.com/api/create-chat-completion/)

每次请求与重试都按会话或任务记录里的 `ownerId` 取当前凭据。个人 Key 只发送到 `https://api.deepseek.com`。作业载荷、检查点及日志均不含 Key。更换或移除影响随后发起的请求，已发送给服务商的请求可能继续计费。已生成的项目和课程可继续查看。移除保存的凭据后，用户仍可以在 DeepSeek 平台管理或撤销原 Key。

数据库保存版本化 AES-256-GCM 密文，使用随机 96 位 nonce、128 位标签，并将账户 UUID 作为附加认证数据。使用 HKDF-SHA256 与专用上下文从现有 `BETTER_AUTH_SECRET` 派生加密密钥。网站与 worker 共用这份服务端秘密；轮换它需要用户重新填写 Key。迁移只创建空表。

在线模式缺少个人 Key 时，提示用户配置。显式使用离线演示配置时，尚未添加 Key 的账号可以用 FakeLLM 体验。已有个人 Key 的账号在两种配置下都走真实接口。独立评测和接口检查通过 `evalRunId` 运行，继续使用各自进程配置的 `DEEPSEEK_API_KEY` 与 `DEEPSEEK_BASE_URL`。
