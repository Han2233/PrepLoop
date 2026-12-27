# 单机部署

生产环境运行 Web、worker 和 PostgreSQL 17。Web 仅监听宿主机的回环地址，由已有的 HTTPS 反向代理对外提供服务。worker 与 Web 使用同一个镜像、媒体卷和账户加密密钥。服务器可只接收构建好的镜像。

## 构建和发版

在有 Docker 的构建机上，从要发布的提交构建目标架构的镜像。下面以 x86-64 Linux 为例。每次发版使用新的镜像标签。

```sh
docker buildx build --platform linux/amd64 --load -t preploop:RELEASE .
docker save preploop:RELEASE -o preploop-RELEASE.tar
```

在服务器的专用目录放置镜像归档和 `compose.production.yml`。镜像不包含本地账户、录音、数据库内容或运行密钥。首次启动前，在此目录创建仅维护者可读的 `.env`。

| 配置 | 取值 |
| --- | --- |
| `PREPLOOP_IMAGE` | 已导入的版本标签，例如 `preploop:RELEASE` |
| `POSTGRES_PASSWORD` | 用 `openssl rand -hex 32` 单独生成的随机值 |
| `BETTER_AUTH_SECRET` | 用 `openssl rand -hex 48` 生成一次，后续更新保留并备份 |
| `BETTER_AUTH_URL` | 浏览器访问的 HTTPS 源，含实际使用的非标准端口 |
| `AUTH_ALLOW_SIGNUP` | 设为 `true` 时，登录页显示「注册账户」，访客可在 `/register` 自行注册。省略或设为 `false` 时关闭公开注册。 |
| `PREPLOOP_PORT` | 宿主机回环端口，默认 3210 |
| `SPEECH_PROVIDER` | 接入百炼时填 `aliyun`，并提供 `DASHSCOPE_API_KEY`。使用工作空间时同时填写 `DASHSCOPE_WORKSPACE_ID` |

```sh
chmod 600 .env
docker load -i preploop-RELEASE.tar
docker compose -f compose.production.yml config --quiet
docker compose -f compose.production.yml up -d --wait
docker compose -f compose.production.yml ps -a
docker compose -f compose.production.yml logs --tail 10 worker
```

Compose 等待 PostgreSQL 健康，执行版本里的追加迁移，迁移成功后启动 Web 和 worker。迁移容器应以 0 退出。Web 应报告 healthy，worker 应记录 `worker.ready`。更新前先备份，再切换镜像标签并执行相同命令。

### 升级到 v1.0.0

1. 暂停新请求，等待正在处理的任务结束。按[备份与恢复](#备份与恢复)保存数据、媒体与配置。升级时在备份步骤中先停在复制配置之后，保持旧 Web 和 worker 停止。
2. 使用新标签构建镜像。镜像会用运行账户加载公共题库并校验格式。保留旧镜像、数据库卷、媒体卷和 `BETTER_AUTH_SECRET`。更新 `PREPLOOP_IMAGE` 后用上面的 Compose 命令启动，确保 Web 和 worker 同步更新。
3. 用 `docker compose -f compose.production.yml logs migrate` 和 `ps -a` 确认迁移成功。最后一项迁移 `0030_lesson_practice.sql` 增加每课练习记录和账户选择标记，保留已有课程、阅读进度与练习开关。若旧备课任务提示输入已变更，在当前项目重新发起。
4. 核对首页示例、旧项目与课内进度。免登录示例使用预设内容。测试真实项目时，已保存的个人 Key 可能产生费用，即使管理员在本地将 `AI_PROVIDER` 设为 `fake`。离线验收请使用独立数据库、未保存 Key 的账号，网站和 worker 均设为 `AI_PROVIDER=fake`、`SPEECH_PROVIDER=fake`。

本版沿用整课审核。额外独立解题、事实核验试验、并行整审和文字面试提前复盘默认关闭，公共成课批准列表为空。自行维护环境变量时可对照 [.env.example](../.env.example) 检查两端设置。更新公共考点按照[题库维护说明](interview-bank-maintenance.md)操作，检查通过后重新构建镜像。

## 入口与账户

反向代理转发到 `http://127.0.0.1:3210`，传递真实的公开 Host 和 `X-Forwarded-Proto: https`。关闭响应缓冲以支持流式回复，为录音上传保留足够的请求体大小（当前上限 128 MiB，代理可设 130 MiB）。证书由入口维护者自动续期。PostgreSQL 无宿主机端口映射。

使用已开通的成员账户登录，进入“账户”填写个人 DeepSeek API Key。线上固定使用个人 Key 模式。每位成员自行承担 DeepSeek 用量。Web 与 worker 的 `BETTER_AUTH_SECRET` 必须一致，改变该值后原有个人 Key 需要重新录入。修改服务器 `.env` 中的注册开关后，运行 `docker compose -f compose.production.yml up -d --no-deps --wait web` 使设置生效。

### 首次开通成员

管理员可以在服务器终端为新成员开通账户。先将邮箱换成实际地址。下面的命令只在这个短时管理进程中调用注册服务，公开站点保持关闭注册。一次性生成的初始密码显示在当前终端，请私下交付给成员。

```sh
docker compose -f compose.production.yml exec -T worker node --import tsx - 'member@example.org' <<'NODE'
const { randomBytes } = require('node:crypto');
const { eq } = require('drizzle-orm');
const { getDb } = require('./src/server/db/client.ts');
const { users } = require('./src/server/db/schema/index.ts');
const { createAuth } = require('./src/server/auth/create-auth.ts');
const { requireAuthSettings } = require('./src/server/env.ts');
const { credentialsSchema } = require('./src/lib/auth-form.ts');
const db = getDb();
(async () => {
  const input = credentialsSchema.parse({ email: process.argv[2], password: randomBytes(20).toString('base64url') });
  if ((await db.select({ id: users.id }).from(users).where(eq(users.email, input.email))).length) {
    throw new Error('该邮箱已有账户');
  }
  const auth = createAuth(db, { ...requireAuthSettings(), allowSignUp: true, autoSignIn: false });
  await auth.api.signUpEmail({ body: { ...input, name: input.email.split('@')[0] } });
  console.log(input.email, input.password);
})().catch(() => { console.error('开通失败，请检查邮箱和数据库。'); process.exitCode = 1; }).finally(() => db.$client.end());
NODE
```

## 备份与恢复

在私有备份目录中保存数据库、媒体和运行配置。为得到一致的数据库与文件快照，先停止 Web 和 worker。下面的命令用于 Linux 宿主机。

```sh
umask 077
mkdir -p backup
docker compose -f compose.production.yml stop web worker
docker compose -f compose.production.yml exec -T postgres pg_dump -U preploop -d preploop -Fc > backup/preploop.dump
docker compose -f compose.production.yml run --rm --no-deps -T worker tar -C /data -czf - . > backup/media.tar.gz
cp -p .env backup/runtime.env
docker compose -f compose.production.yml up -d --wait
```

恢复时在**独立的新环境**中使用备份的运行配置和原镜像，先启动空的 PostgreSQL，再恢复转储和媒体，最后启动服务。

```sh
docker compose -f compose.production.yml up -d --wait postgres
docker compose -f compose.production.yml exec -T postgres pg_restore -U preploop -d preploop --exit-on-error < backup/preploop.dump
docker compose -f compose.production.yml run --rm --no-deps -T worker tar -C /data -xzf - < backup/media.tar.gz
docker compose -f compose.production.yml up -d --wait
```

恢复后核对登录、一个已有项目的媒体读取和 worker 日志。升级后的数据库如需回退，先验证旧镜像与现有 schema 兼容，或切回独立恢复的备份环境。
