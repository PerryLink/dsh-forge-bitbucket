# Configuration — dsh-forge-bitbucket

This document describes the configuration and authentication options for `dsh-forge-bitbucket`, the Bitbucket Cloud (`bitbucket.org`) provider for the DeepSeek Harness 0.3.x forge registry.

## Profile Configuration (`cordis.patch.yml`)

The bundle ships `cordis.patch.yml` (registers the Bitbucket provider into an active `ctx.forge` registry) and an optional `cordis.forge-registry.patch.yml` overlay if the forge registry is not yet mounted.

```yaml
- insert:
    - id: forge-bitbucket
      name: dsh-forge-bitbucket
      config:
        authMode: bearer
        tokenEnv: BITBUCKET_TOKEN
```

## Authentication & Parameters

| Key | Type | Default | Description |
|---|---|---|---|
| `authMode` | `string` | `bearer` | Authentication mode: `bearer` (OAuth 2.0 / access token) or `basic` (Atlassian account email + scoped API token; legacy app passwords are retired and unsupported). |
| `tokenEnv` | `string` | `BITBUCKET_TOKEN` | Environment variable holding the Bitbucket access token or scoped Atlassian API token. |
| `emailEnv` | `string` | `BITBUCKET_EMAIL` | Environment variable holding the Atlassian account email (required when `authMode: 'basic'`). |
| `apiBaseUrl` | `string` | `https://api.bitbucket.org/2.0` | Bitbucket Cloud REST API 2.0 base URL (overridable for testing or proxies). |
| `hosts` | `string[]` | `['bitbucket.org']` | Hostnames matched by this provider. |

## Required Scopes

- **API token**: `read:repository:bitbucket`, `read:pullrequest:bitbucket`, `read:user:bitbucket` (for `readiness`), and `write:pullrequest:bitbucket` (for `markReady` and `merge`).
- **OAuth**: `account`, `repository`, and `pullrequest:write`.
