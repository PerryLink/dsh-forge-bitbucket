# dsh-forge-bitbucket

[![DSH plugin](https://img.shields.io/badge/dsh--plugin-✅-green)](https://github.com/topics/dsh-plugin)

English | [简体中文](README-zh.md)

**Bitbucket Cloud (`bitbucket.org`, REST API 2.0) forge provider for DeepSeek Harness 0.4.x — registers into `ctx.forge` with commit-SHA resolution, mergeability checks, diffstat, and async merge polling.**

<!-- automd:compat -->
DSH `>=0.4.0-rc.1 <0.5.0-0` (`0.4.1-alpha.1` PTC default mode compatible) · Node `^24.22.3 || >=26.13.1` · Apache-2.0 · Zero runtime dependencies
<!-- /automd:compat -->

<!-- automd:npm-downloads -->
> npm 累计下载量：**923**（2026-12-19 至 2026-12-21，[官方 API 核验](https://api.npmjs.org/downloads/point/2026-12-19:2026-12-21/dsh-forge-bitbucket)；npm 官方口径，含 CI/镜像/爬虫）
<!-- /automd:npm-downloads -->


### Try This First

> Check the open pull request status, `mergeability/checks`, and diffstat for the current Bitbucket Cloud branch.

## Overview

`dsh-forge-bitbucket` implements the DeepSeek Harness (DSH) 0.4.x `ForgeProvider` contract for Bitbucket Cloud (`bitbucket.org`, `https://api.bitbucket.org/2.0`). It ships as a zero-dependency provider library and Cordis plugin bundle so DSH workflows backed by `ctx.forge` can read and manage Bitbucket Cloud pull requests seamlessly.

The provider handles Bitbucket Cloud-specific API details transparently, including expanding 12-character abbreviated commit hashes into full SHAs with an LRU cache, querying `mergeability/checks`, mapping commit statuses into `fetchChecks`, following pinned `links.diff` and `links.diffstat` endpoints, and polling HTTP `202` asynchronous merge tasks.

## Quick Start

Install the package in your DeepSeek Harness workspace:

```bash
dsh plugin --profile <name> add dsh-forge-bitbucket
```

Export a Bitbucket Cloud access token (default `authMode: 'bearer'`):

```bash
# macOS / Linux
export BITBUCKET_TOKEN="your-bitbucket-access-token"
# Windows PowerShell
$env:BITBUCKET_TOKEN = "your-bitbucket-access-token"
```

Restart your profile and try in a Bitbucket-backed repo: `Check the open pull request status and mergeability checks for this branch`. Alternatively, configure `authMode: 'basic'` with your Atlassian account email (`BITBUCKET_EMAIL`) and a scoped Bitbucket API token (legacy Bitbucket app passwords are retired and unsupported). Full Cordis configuration examples are in [docs/configuration.md](docs/configuration.md).

## Core Capabilities

- **Full required `ForgeProvider` contract**: Implements `repositoryFromRemote`, `changeRequestFromUrl`, `changeRequestUrl`, `fetch`, `findByHead`, `readiness`, `markReady`, `merge`, `diff`, `fileText`, and `fileUrl`.
- **Optional checks & description extensions**: Implements `fetchChecks` (mapped from Bitbucket commit statuses), `readDescription`, and `snapshotBatchSize`.
- **Bitbucket Cloud quirk handling**: Expands 12-character short commit hashes to full SHAs with an LRU cache, evaluates PR readiness via `mergeability/checks`, follows pinned `links.diff` / `links.diffstat` URLs, and polls `202` async merge tasks to completion.
- **Modern authentication modes**: Supports `bearer` (`BITBUCKET_TOKEN`, default) and `basic` (`BITBUCKET_EMAIL` + scoped API token), rejecting retired legacy app passwords.
- **Zero runtime dependencies**: Relies solely on Node.js built-ins.

## How It Works

1. **Registration**: The Cordis plugin registers the Bitbucket Cloud provider into DSH's `ctx.forge` service.
2. **Coordinate & SHA Normalization**: Remote URLs and PR links on `bitbucket.org` are parsed into `ForgeRepository` coordinates, while abbreviated 12-character commit hashes returned by Bitbucket APIs are resolved to full SHAs and cached in an LRU table.
3. **API & Async Merge Execution**: Requests target `https://api.bitbucket.org/2.0` using Bearer or Basic auth; diffs follow pinned API links, and `202 Accepted` merge responses are polled until completion or timeout.

## Commands, Tools & UI

`dsh-forge-bitbucket` exposes no standalone slash commands or custom UI widgets; it plugs directly into DSH's `ctx.forge` registry for use by any Forge-aware command or plugin.

| Integration Layer | Supported Methods | Purpose |
| --- | --- | --- |
| Remote & URL parsing | `repositoryFromRemote`, `changeRequestFromUrl`, `changeRequestUrl` | Normalize `bitbucket.org` remotes and PR links |
| PR reads & files | `fetch`, `findByHead`, `readiness`, `diff`, `fileText`, `fileUrl` | Query PR state, `mergeability/checks`, diffs, and file contents |
| PR writes | `markReady`, `merge` | Mark draft PRs ready and execute merges (with `202` async polling) |
| Optional extensions | `fetchChecks`, `readDescription`, `snapshotBatchSize` | Surface commit statuses, PR descriptions, and batch sizes |

## Configuration

Configure via `cordis.patch.yml` and environment variables; see [docs/configuration.md](docs/configuration.md) for full details:

- `authMode`: `'bearer'` (default, uses `BITBUCKET_TOKEN`) or `'basic'` (uses `BITBUCKET_EMAIL` + scoped API token).
- `tokenEnv` / `emailEnv`: Override default environment variable names for credentials.
- Timeout, polling, and cache options: Configurable in `cordis.patch.yml` (see [docs/configuration.md](docs/configuration.md)).

## Security Boundaries, Permissions & Known Limitations

- **Modern credentials only**: Legacy Bitbucket app passwords are retired and unsupported; use Repository/Workspace Access Tokens (`bearer`) or Atlassian email + scoped API tokens (`basic`).
- **Pinned diff links**: Only follows pinned `links.diff` and `links.diffstat` endpoints on trusted Bitbucket API hosts, keeping tokens out of logs and URLs.
- **Verification boundary**: 58/58 automated tests pass against local mock servers and the real DSH `ForgeService`, plus an anonymous read-only probe succeeded against `atlassian/aws-code-deploy` PR #55. Authenticated live write operations (`markReady`, `merge`) have **not** yet been verified against a live Bitbucket Cloud workspace.

## Compatibility

- **DeepSeek Harness**: `>=0.4.0-rc.1 <0.5.0-0` (compatible with `0.4.1-alpha.1` PTC default mode)
- **Node.js**: `^24.22.3 || >=26.13.1`
- **Runtime dependencies**: Zero
- **Target forge**: Bitbucket Cloud (`bitbucket.org`, REST API 2.0)

## Extensions & Advanced Usage

- **Direct library import**: Import the Bitbucket provider directly in custom Node.js tooling or Cordis plugins without loading the full bundle.
- **High-throughput commit resolution**: Tune the built-in LRU cache and `snapshotBatchSize` when reviewing repositories with long commit histories.

## FAQ

**Can I use a legacy Bitbucket app password?**
No. Legacy app passwords are retired and unsupported. Use `authMode: 'bearer'` with `BITBUCKET_TOKEN`, or `authMode: 'basic'` with `BITBUCKET_EMAIL` and a scoped Atlassian API token.

**Why does `dsh-forge-bitbucket` resolve 12-character hashes?**
Several Bitbucket Cloud REST 2.0 responses return abbreviated 12-character commit hashes, whereas DSH `ForgeService` expects full 40-character SHAs. The provider resolves and caches full SHAs automatically.

**Have live write operations been tested?**
Only local mock tests (58/58), real DSH `ForgeService` integration tests, and an anonymous read-only probe on `atlassian/aws-code-deploy` PR #55 have been run. Validate `markReady` and `merge` on a test repository before production use.

## Ecosystem & Interoperability

`dsh-forge-bitbucket` is part of the PerryLink Forge provider suite alongside `dsh-forge-azure` and `dsh-forge-gitee`, and interoperates with any DSH plugin built on `ctx.forge`. See [docs/family.md](docs/family.md) for the complete PerryLink plugin catalog.

## Development & License

```bash
npm test
```

Licensed under the [Apache-2.0](LICENSE) License.

<!-- automd:footer -->

### 从 DSH Desktop 市场安装

所有 PerryLink 插件均可在 DSH Desktop 内置市场中浏览：**市场 → 来源 → 添加来源 → 粘贴** `https://perrylink-dsh-catalog.perrylink.workers.dev/catalog-source.json` **→ 选中**。安装仍需通过市场的 npm 身份校验与你的确认。
<!-- /automd:footer -->
