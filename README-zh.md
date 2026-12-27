# dsh-forge-bitbucket

[![DSH plugin](https://img.shields.io/badge/dsh--plugin-✅-green)](https://github.com/topics/dsh-plugin)

[English](README-en.md) | 简体中文

**面向 DeepSeek Harness 0.3.x 的 Bitbucket Cloud（`bitbucket.org`，REST API 2.0）Forge 提供器——注册到 `ctx.forge`，内置短 SHA 补全、合并就绪检查与 `202` 异步合并轮询。**

<!-- automd:compat -->
DSH `>=0.4.0-rc.1 <0.5.0-0` · Node `>=24.9.0 <25 || >=26.13.1` · Apache-2.0 · 零运行时依赖
<!-- /automd:compat -->

<!-- automd:npm-downloads -->
> npm 累计下载量：**923**（2026-12-19 至 2026-12-21，[官方 API 核验](https://api.npmjs.org/downloads/point/2026-12-19:2026-12-21/dsh-forge-bitbucket)；npm 官方口径，含 CI/镜像/爬虫）
<!-- /automd:npm-downloads -->

## 简介

`dsh-forge-bitbucket` 为 DeepSeek Harness（DSH）0.3.x 实现了面向 Bitbucket Cloud（`bitbucket.org`，`https://api.bitbucket.org/2.0`）的 `ForgeProvider` 契约，以零依赖提供器库与 Cordis 插件形态交付，使所有基于 `ctx.forge` 的工作流都能直接访问 Bitbucket Cloud 拉取请求。

插件针对 Bitbucket Cloud REST 2.0 的接口特性做了专门适配：使用 LRU 缓存将接口返回的 12 位缩写提交哈希自动补全为完整 SHA，调用 `mergeability/checks` 评估合入条件，将提交状态映射为 `fetchChecks`，跟随受控的 `links.diff` / `links.diffstat` 链接，并对 HTTP `202` 异步合并任务执行状态轮询。

## 快速上手

在 DeepSeek Harness 工作区中安装插件：

```bash
dsh plugin --profile <name> add dsh-forge-bitbucket
```

导出 Bitbucket Cloud 访问令牌（默认 `authMode: 'bearer'`）：

```bash
# macOS / Linux
export BITBUCKET_TOKEN="your-bitbucket-access-token"
# Windows PowerShell
$env:BITBUCKET_TOKEN = "your-bitbucket-access-token"
```

重启对应 profile 后，在 Bitbucket 仓库会话中直接试一句：`查看当前分支 PR 的状态和可合并性检查结果`。也可切换为 `authMode: 'basic'`，配合 Atlassian 账号邮箱（`BITBUCKET_EMAIL`）与带权限范围的 API Token 使用（传统 App Password 已退役，不再支持）。完整 Cordis 配置见 [docs/configuration.md](docs/configuration.md)。

## 核心能力

- **完整必需 `ForgeProvider` 契约**：实现 `repositoryFromRemote`、`changeRequestFromUrl`、`changeRequestUrl`、`fetch`、`findByHead`、`readiness`、`markReady`、`merge`、`diff`、`fileText` 与 `fileUrl`。
- **可选检查与描述扩展**：实现 `fetchChecks`（由 Bitbucket commit statuses 映射）、`readDescription` 与 `snapshotBatchSize`。
- **Bitbucket Cloud 特性适配**：自动将 12 位缩写提交哈希补全为完整 SHA 并进行 LRU 缓存；通过 `mergeability/checks` 获取就绪度；跟随固定受控的 `links.diff` / `links.diffstat`；自动轮询 `202` 异步合并任务。
- **现代认证模式**：支持 `bearer`（默认，`BITBUCKET_TOKEN`）与 `basic`（`BITBUCKET_EMAIL` + 作用域 API Token），拒绝已废弃的旧版 App Password。
- **零运行时依赖**：仅使用 Node.js 内置能力，无额外第三方包依赖。

## 工作原理

1. **服务注册**：Cordis 插件启动后将 Bitbucket Cloud 提供器注册至 DSH 的 `ctx.forge` 服务。
2. **坐标与完整 SHA 归一化**：解析 `bitbucket.org` 远程地址与 PR 链接；遇到接口返回的 12 位短提交哈希时自动查询完整 SHA 并写入 LRU 缓存。
3. **API 调用与异步合并轮询**：向 `https://api.bitbucket.org/2.0` 发起 Bearer 或 Basic 认证请求，沿受控链接读取 diff，并在收到 `202 Accepted` 合并响应时持续轮询直至完成或超时。

## 命令、工具与界面

`dsh-forge-bitbucket` 不提供独立斜杠命令或自定义 UI，而是直接接入 DSH `ctx.forge` 服务层，供所有依赖 `ctx.forge` 的命令与插件调用。

| 集成层面 | 已实现方法 | 用途说明 |
| --- | --- | --- |
| 远程与 URL 解析 | `repositoryFromRemote`、`changeRequestFromUrl`、`changeRequestUrl` | 解析 `bitbucket.org` 远程地址与 PR 链接 |
| PR 读取与文件 | `fetch`、`findByHead`、`readiness`、`diff`、`fileText`、`fileUrl` | 读取 PR 状态、`mergeability/checks`、diff 与文件内容 |
| PR 写操作 | `markReady`、`merge` | 标记 PR 就绪并执行合并（含 `202` 异步任务轮询） |
| 可选扩展 | `fetchChecks`、`readDescription`、`snapshotBatchSize` | 提供提交状态检查、PR 描述与批大小配置 |

## 配置

通过 `cordis.patch.yml` 与环境变量配置，完整字段与示例见 [docs/configuration.md](docs/configuration.md)：

- `authMode`：认证模式，支持 `'bearer'`（默认，读取 `BITBUCKET_TOKEN`）或 `'basic'`（读取 `BITBUCKET_EMAIL` + 作用域 API Token）。
- `tokenEnv` / `emailEnv`：自定义凭据环境变量名。
- 超时、异步合并轮询与缓存参数：均可在 `cordis.patch.yml` 中按需调整（见 [docs/configuration.md](docs/configuration.md)）。

## 安全边界、权限与已知限制

- **仅支持现代凭据**：旧版 Bitbucket App Password 已退役且不受支持，请使用 Access Token（`bearer`）或 Atlassian 邮箱 + 作用域 API Token（`basic`）。
- **受控链接与凭据隔离**：仅跟随固定域名下的 `links.diff` / `links.diffstat` 链接，凭据不进入 URL 或日志。
- **实测边界说明**：当前 58/58 项本地 mock 与真实 DSH `ForgeService` 集成测试全部通过，并针对公开仓库 `atlassian/aws-code-deploy` PR #55 完成了匿名只读探针验证；**尚未在真实 Bitbucket Cloud 工作区验证带鉴权的写操作（`markReady`、`merge`）**。

## 兼容性

- **DeepSeek Harness**：`>=0.4.0-rc.1 <0.5.0-0`
- **Node.js**：`>=24.9.0 <25 || >=26.13.1`
- **运行时依赖**：零依赖
- **目标托管平台**：Bitbucket Cloud（`bitbucket.org`，REST API 2.0）

## 扩展与进阶

- **直接作为库引入**：可在自研 Node.js 工具或 Cordis 插件中直接导入提供器实例。
- **长历史仓库调优**：针对提交频繁的仓库，可按需调整 LRU 缓存容量与 `snapshotBatchSize`。

## FAQ

**还能使用旧版 Bitbucket App Password 吗？**
不能。旧版 App Password 已退役且本插件不支持，请改用 `BITBUCKET_TOKEN`（`bearer`）或 `BITBUCKET_EMAIL` + 作用域 API Token（`basic`）。

**为什么要内置 12 位短哈希补全和 LRU 缓存？**
Bitbucket Cloud REST 2.0 多处响应仅返回 12 位缩写提交哈希，而 DSH `ForgeService` 需要完整 40 位 SHA；内置补全与缓存可在满足契约的同时减少重复 API 请求。

**线上写操作已经验证过了吗？**
目前仅完成了 58/58 本地 mock、真实 DSH `ForgeService` 集成测试以及 `atlassian/aws-code-deploy` PR #55 的匿名只读探针，建议在正式仓库启用 `merge` 前先在测试仓库验证。

## 生态与互操作

`dsh-forge-bitbucket` 与 `dsh-forge-azure`、`dsh-forge-gitee` 共同组成 PerryLink 多平台 Forge 提供器套件，可与所有基于 `ctx.forge` 的 DSH 插件互操作。完整的 PerryLink 插件目录见 [docs/family.md](docs/family.md)。

## 开发与许可证

```bash
npm test
```

本项目基于 [Apache-2.0](LICENSE) 许可证开源。

<!-- automd:footer -->
