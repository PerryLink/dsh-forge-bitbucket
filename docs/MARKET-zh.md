# dsh-forge-bitbucket 市场介绍（中文）

## 一句话定位

面向 DSH 0.4.x 的 Bitbucket Cloud（`bitbucket.org`，REST API 2.0）代码托管适配器，直接接入 `ctx.forge` 实现 PR 评审、提交哈希补全与异步合并轮询。

## 核心痛点与解决方式

- **短哈希与异步合并适配**：自动将 Bitbucket API 返回的 12 位短提交哈希解析为 40 位完整 SHA（内置 LRU 缓存），并自动轮询 HTTP `202 Accepted` 异步合并任务。
- **完整 ForgeProvider 与检查映射**：实现全部必需方法及 `fetchChecks`、`readDescription`、`snapshotBatchSize`，查询 `mergeability/checks` 并遵循受信任的 `links.diff` / `links.diffstat` 端点。
- **现代凭据安全规范**：支持 `authMode: 'bearer'`（默认 `BITBUCKET_TOKEN`）与 `authMode: 'basic'`（`BITBUCKET_EMAIL` + 作用域 API Token），拒绝已退役的旧版 App Password。

## 安全与验证边界

- **验证范围**：本地 Mock 测试、真实 DSH `ForgeService` 集成测试及公开只读探测均已通过；尚未在真实 Bitbucket Cloud 工作区执行在线写操作（`markReady` / `merge`）验证，建议先在测试仓验证。
- **零运行时依赖**：纯 ESM 实现，仅依赖 Node.js 内置 API。
