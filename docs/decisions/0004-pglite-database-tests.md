# ADR-0004：数据库集成测试使用 PGlite

- 状态：已接受
- 日期：2026-11-20
- 相关：M0-02、[ADR-0002](0002-tech-stack.md)

## 背景

日常开发和 CI 都需要通过 `pnpm test` 验证 repository。每个测试需要一份干净的数据，并能发现生产迁移与 Drizzle schema 不一致的问题。

## 决定

采用 PGlite 0.4 系列作为测试依赖，与应用采用相同的 PostgreSQL 17 主版本。数据库测试使用 `src/server/db/testing/database-test.ts` 导出的 `databaseTest`，通过 `async ({ db }) => …` 取得自己的数据库。每个测试都在内存里启动一个实例，从 `drizzle/` 应用全部迁移，结束时关闭实例。

## 考虑过的其他方案

独立 PostgreSQL 服务能够覆盖多个客户端同时连接的行为，但日常 repository 测试需要额外配置服务、连接和数据隔离。

## 影响

`pnpm test` 可以离线验证 SQL、数据库约束和用户隔离。PGlite 每个实例使用单个连接，多个 worker 竞争同一行锁的行为需用多个真实 PostgreSQL 连接验证。[PGlite 单连接说明](https://pglite.dev/docs/multi-tab-worker)
