# Publishing

This repository is prepared for npm Trusted Publishing (OIDC). The package is
not published yet.

1. First publish `dsh-forge-bitbucket@0.1.0` manually with a valid npm token or
   through the npmjs.com web UI.
2. Open https://www.npmjs.com/package/dsh-forge-bitbucket/access → Trusted
   Publishing → GitHub Actions.
3. Repository: `PerryLink/dsh-forge-bitbucket`; Workflow: `release.yml`;
   Environment: empty; Permission: publish.
4. Push a `v*` tag; `release.yml` runs tests and publishes with provenance.

No npm publication, tag, or push is performed from this working copy.
