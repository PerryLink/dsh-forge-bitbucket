# Changelog

## [Unreleased]

## 0.1.8 - 2027-01-02

- Docs: standardize the 11-language READMEs, market docs, and documentation gate.
- Release: patch version bump.

## 0.1.7 - 2026-12-27

- Compatibility: support DeepSeek Harness `0.4.0-rc.1` and Node `>=24.9.0 <25 || >=26.13.1`.

## 0.1.6 - 2026-12-24

- Compatibility: align with DeepSeek Harness 0.4.0-alpha.1 (`dsh-v0.4.0-alpha.1`); refresh devDependencies/toolchain pins, append-only peer/engines clauses, and the five-language README verification stamps.

## 0.1.5 - 2026-12-23

- Maintenance release: sync the latest repository state, metadata and documentation.

## 0.1.4 - 2026-12-21

- Maintenance release: sync the latest repository state, metadata and documentation.

All notable changes to `dsh-forge-bitbucket` are documented here.

## 0.1.3 - 2026-12-19

- **Trusted Publishing verification release**: 本版仅版本号/文档更新，无代码或依赖变更；用于验证 npm Trusted Publisher（OIDC）配置生效并生成 provenance。

## 0.1.2 — 2026-12-18

- **发布通道补齐**：新增 `.github/workflows/release.yml`（tag `v*` 触发 → `npm test` verify → 当前版本是否已在 npm 的 guard → 需要时 OIDC `npm publish --access public --provenance`）；`0.1.2` 由 2026-12-18-rc4 后续流程 token bootstrap 首发；无功能/依赖改动，rc.4 兼容性沿用 0.1.1 验证。

## 0.1.1 — 2026-12-18

- **DeepSeek Harness `0.3.0-rc.4` compatibility:** re-verified `npm test` (58/58, 7 suites, including 8 real `ForgeService` + Cordis integration tests) against the local DSH `dsh-v0.3.0-rc.4` checkout (`9e7a095561`); the `rc.3` → `rc.4` `forge` contract files (`types.ts`, `keys.ts`) are identical.
- `engines.dsh` remains `>=0.3.0-rc.3 <0.4.0`, which admits `0.3.0-rc.4` and `0.3.0-rc.3` under both strict semver and `includePrerelease: true`; README records the 2026-12-18 verification stamp and rc.4 checkout baseline.
- Version carriers synced to `0.1.1` (package metadata, `User-Agent`, README); this changelog ships in the package. `PUBLISHING.md` now records that `release.yml` is not present in this repository yet. No runtime/API behavior change.
- **Release:** `0.1.1` is first-published to npm by the 2026-12-18-rc4 release flow. The first release uses token bootstrap (a valid `NPM_TOKEN`, never stored in the repository); later releases use npm OIDC Trusted Publishing after configuring the trusted publisher on npmjs.com (repo `PerryLink/dsh-forge-bitbucket`, workflow `release.yml`, environment empty, permission publish). This repository currently has no `.github/workflows/release.yml`; add it before relying on OIDC auto-publish.

## 0.1.0 — 2026-12-18

- Initial release: Bitbucket Cloud (`bitbucket.org`) `ForgeProvider` library + Cordis plugin wrapper for the DSH 0.3.x forge registry. Implements all required methods plus optional `fetchChecks`, `readDescription` and `snapshotBatchSize`, with `markReady`/`merge` writes, loopback mock tests, and real DSH `ForgeService` integration tests. Zero runtime dependencies; `engines.dsh: >=0.3.0-rc.3 <0.4.0`.
