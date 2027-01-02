<div align="center">

# dsh-forge-bitbucket

**Bitbucket Cloud (bitbucket.org, REST API 2.0) Forge Provider Plugin for DSH 0.4.x**

DSH 0.4.x · v0.1.8 · Forge Provider · Zero Runtime Dependencies

[简体中文](README.md) · **English** · [繁體中文](README-zh-TW.md) · [日本語](README-ja.md) · [한국어](README-ko.md) · [हिन्दी](README-hi.md) · [Español](README-es.md) · [Português](README-pt.md) · [Français](README-fr.md) · [Deutsch](README-de.md) · [Русский](README-ru.md)

</div>

`dsh-forge-bitbucket` (Cordis ID: `perrylink-forge-bitbucket`) implements the DeepSeek Harness (DSH) 0.4.x `ForgeProvider` contract for Bitbucket Cloud (`bitbucket.org`, REST API 2.0). It transparently resolves 12-character abbreviated commit hashes into full 40-character SHAs via an LRU cache, evaluates `mergeability/checks`, follows pinned diff endpoints, and polls HTTP `202` async merge tasks.

## Core Capabilities

- **Full Required `ForgeProvider` Contract**: Implements `repositoryFromRemote`, `changeRequestFromUrl`, `changeRequestUrl`, `fetch`, `findByHead`, `readiness`, `markReady`, `merge`, `diff`, `fileText`, and `fileUrl`.
- **Checks & Description Extensions**: Implements `fetchChecks` (mapped from commit statuses), `readDescription`, and `snapshotBatchSize`.
- **Bitbucket Cloud Quirk Handling**: Expands 12-character commit hashes to full SHAs with an LRU cache, queries `mergeability/checks`, follows pinned `links.diff` / `links.diffstat` URLs, and polls `202 Accepted` async merges.
- **Modern Auth Modes**: Supports `bearer` (`BITBUCKET_TOKEN`, default) and `basic` (`BITBUCKET_EMAIL` + scoped API token), rejecting retired legacy app passwords.

## Integration Surface

| Layer | Supported Methods | Purpose |
| --- | --- | --- |
| Remote & URL parsing | `repositoryFromRemote`, `changeRequestFromUrl`, `changeRequestUrl` | Normalize `bitbucket.org` remotes and PR links. |
| PR reads & files | `fetch`, `findByHead`, `readiness`, `diff`, `fileText`, `fileUrl` | Query PR state, `mergeability/checks`, diffs, and file contents. |
| PR writes | `markReady`, `merge` | Mark draft PRs ready and execute merges (with `202` async polling). |
| Optional extensions | `fetchChecks`, `readDescription`, `snapshotBatchSize` | Surface commit statuses, PR descriptions, and batch sizes. |

## Installation

Requirements: DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`, Node.js `^24.22.3 || >=26.13.1` (pure ESM, zero runtime dependencies).

```bash
dsh plugin --profile <name> add dsh-forge-bitbucket
```

Export `BITBUCKET_TOKEN` for default `bearer` auth, or configure `authMode: "basic"` with `BITBUCKET_EMAIL` and a scoped Atlassian API token.

## Configuration

| Key | Default | Description |
| --- | --- | --- |
| `hosts` | `["bitbucket.org"]` | Allowed Bitbucket Cloud hostnames. |
| `tokenEnv` | `"BITBUCKET_TOKEN"` | Environment variable name holding the Bitbucket token. |
| `authMode` | `"bearer"` | Auth transport mode: `"bearer"` or `"basic"`. |
| `emailEnv` | `"BITBUCKET_EMAIL"` | Environment variable for Atlassian account email under `"basic"` mode. |
| `apiBaseUrl` | `undefined` | Optional custom REST API base URL for testing or custom gateways. |
| `timeoutMs` | `15000` | Per-request HTTP timeout in milliseconds. |

See [docs/configuration.md](docs/configuration.md) for polling, cache, and pagination options.

## Security & Privacy

- **Modern Credentials Only**: Retired legacy Bitbucket app passwords are unsupported; tokens never appear in URLs or logs.
- **Pinned Diff Endpoints**: Only follows pinned `links.diff` and `links.diffstat` endpoints on trusted Bitbucket API hosts.
- **Verification Boundary**: Local mock tests, real DSH `ForgeService` integration tests, and an anonymous read-only probe pass; authenticated live writes (`markReady`, `merge`) have not yet been verified on a live workspace—validate on a test repo first.

## Documentation & License

- Chinese Market Brief: [docs/MARKET-zh.md](docs/MARKET-zh.md)
- English Market Brief: [docs/MARKET-en.md](docs/MARKET-en.md)
- Screenshot Storyboard: [docs/SCREENSHOT-STORYBOARD.md](docs/SCREENSHOT-STORYBOARD.md)
- Configuration & Ecosystem: [docs/configuration.md](docs/configuration.md) · [docs/family.md](docs/family.md)
- License: Apache-2.0, see [LICENSE](LICENSE)
