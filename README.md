<div align="center">

# dsh-forge-bitbucket

**面向 DSH 0.4.x 的 Bitbucket Cloud（bitbucket.org，REST API 2.0）代码托管适配器**

DSH 0.4.x · v0.1.8 · Forge Provider · 零运行时依赖

**简体中文** · [English](README-en.md) · [繁體中文](README-zh-TW.md) · [日本語](README-ja.md) · [한국어](README-ko.md) · [हिन्दी](README-hi.md) · [Español](README-es.md) · [Português](README-pt.md) · [Français](README-fr.md) · [Deutsch](README-de.md) · [Русский](README-ru.md)

</div>

`dsh-forge-bitbucket`（Cordis ID：`perrylink-forge-bitbucket`）为 DeepSeek Harness（DSH）0.4.x 的 `ctx.forge` 注册表实现 Bitbucket Cloud（`bitbucket.org`，REST API 2.0）适配器，透明处理 12 位短提交哈希自动补全为完整 40 位 SHA（LRU 缓存）、`mergeability/checks` 检查、受信任差异端点与 HTTP `202` 异步合并轮询。

## 核心能力

- **完整 `ForgeProvider` 接口**：实现 `repositoryFromRemote`、`changeRequestFromUrl`、`changeRequestUrl`、`fetch`、`findByHead`、`readiness`、`markReady`、`merge`、`diff`、`fileText` 与 `fileUrl`。
- **检查与描述扩展**：实现 `fetchChecks`（映射提交状态）、`readDescription` 与 `snapshotBatchSize`。
- **Bitbucket Cloud 特性适配**：自动将 12 位短哈希解析为完整 SHA 并缓存，查询 `mergeability/checks`，仅跟随受信任的 `links.diff` / `links.diffstat` 链接，并自动轮询 `202 Accepted` 异步合并任务。
- **现代凭据模式**：支持 `bearer`（默认 `BITBUCKET_TOKEN`）与 `basic`（`BITBUCKET_EMAIL` + 作用域 API Token），明确拒绝已退役的旧版 App Password。

## 集成能力一览

| 集成层 | 支持方法 | 说明 |
| --- | --- | --- |
| 坐标解析 | `repositoryFromRemote`、`changeRequestFromUrl`、`changeRequestUrl` | 标准化 `bitbucket.org` 远程地址与 PR 链接。 |
| 只读查询 | `fetch`、`findByHead`、`readiness`、`diff`、`fileText`、`fileUrl` | 查询 PR 状态、`mergeability/checks`、差异与文件内容。 |
| 写入操作 | `markReady`、`merge` | 标记草稿 PR 就绪并执行合并（含 `202` 异步轮询）。 |
| 可选扩展 | `fetchChecks`、`readDescription`、`snapshotBatchSize` | 提供提交状态检查、PR 描述与快照分批大小控制。 |

## 安装

环境要求：DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`，Node.js `^24.22.3 || >=26.13.1`（纯 ESM，零运行时依赖）。

```bash
dsh plugin --profile <name> add dsh-forge-bitbucket
```

安装后在环境变量中导出 `BITBUCKET_TOKEN`（默认 `bearer` 模式）；若使用 `basic` 模式，请配置 Atlassian 账号邮箱环境变量 `BITBUCKET_EMAIL` 与作用域 API Token。

## 配置说明

| 键 | 默认值 | 说明 |
| --- | --- | --- |
| `hosts` | `["bitbucket.org"]` | 允许匹配的 Bitbucket Cloud 主机列表。 |
| `tokenEnv` | `"BITBUCKET_TOKEN"` | 保存 Bitbucket 访问令牌的环境变量名。 |
| `authMode` | `"bearer"` | 鉴权传输方式，可选 `"bearer"` 或 `"basic"`。 |
| `emailEnv` | `"BITBUCKET_EMAIL"` | `basic` 模式下保存 Atlassian 邮箱的环境变量名。 |
| `apiBaseUrl` | `undefined` | 可选自定义 REST API 基础地址（测试或网关场景）。 |
| `timeoutMs` | `15000` | 单次 API 请求超时时间（毫秒）。 |

其余轮询、缓存与分页选项详见 [docs/configuration.md](docs/configuration.md)。

## 安全与隐私边界

- **仅支持现代凭据**：拒绝已退役的旧版 Bitbucket App Password；令牌绝不写入 URL 或错误日志。
- **固定差异端点校验**：仅跟随受信任 Bitbucket API 主机上的 `links.diff` 与 `links.diffstat`。
- **验证边界**：本地 Mock HTTP 测试、真实 DSH `ForgeService` 集成测试与公开只读探测均已通过；认证后的在线写操作（`markReady`、`merge`）尚未在真实工作区验证，建议先在测试仓试跑。

## 文档与许可证

- 中文市场说明：[docs/MARKET-zh.md](docs/MARKET-zh.md)
- English Market Brief: [docs/MARKET-en.md](docs/MARKET-en.md)
- 截图分镜与采集规划：[docs/SCREENSHOT-STORYBOARD.md](docs/SCREENSHOT-STORYBOARD.md)
- 详细配置与家族生态：[docs/configuration.md](docs/configuration.md) · [docs/family.md](docs/family.md)
- 许可证：Apache-2.0，见 [LICENSE](LICENSE)
