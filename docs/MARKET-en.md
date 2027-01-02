# dsh-forge-bitbucket Market Brief (English)

## One-Line Positioning

A zero-dependency Bitbucket Cloud (`bitbucket.org`, REST API 2.0) provider for DSH 0.4.x `ctx.forge`, supporting commit-SHA resolution, mergeability checks, diffstat, and async merge polling.

## Problems Solved

- **Bitbucket Cloud Quirk Handling**: Expands 12-character abbreviated commit hashes into full 40-character SHAs via an LRU cache and polls HTTP `202 Accepted` async merge tasks to completion.
- **Full `ForgeProvider` Surface**: Implements all required methods plus `fetchChecks`, `readDescription`, and `snapshotBatchSize`, querying `mergeability/checks` and following pinned `links.diff` / `links.diffstat` URLs.
- **Modern Auth Only**: Supports `bearer` (`BITBUCKET_TOKEN`, default) and `basic` (`BITBUCKET_EMAIL` + scoped API token), rejecting retired legacy app passwords.

## Security & Verification Boundaries

- **Verification Scope**: Local mock tests, real DSH `ForgeService` integration tests, and an anonymous read-only probe pass; authenticated live writes (`markReady`, `merge`) have not yet been verified on a live Bitbucket Cloud workspace.
- **Zero Runtime Dependencies**: Pure ESM using Node.js built-ins only.
