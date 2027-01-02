<div align="center">

# dsh-forge-bitbucket

**Bitbucket Cloud (bitbucket.org, REST API 2.0) Forge-Provider-Plugin für DSH 0.4.x**

DSH 0.4.x · v0.1.7 · Forge Provider · Keine Laufzeitabhängigkeiten

[简体中文](README.md) · [English](README-en.md) · [繁體中文](README-zh-TW.md) · [日本語](README-ja.md) · [한국어](README-ko.md) · [हिन्दी](README-hi.md) · [Español](README-es.md) · [Português](README-pt.md) · [Français](README-fr.md) · **Deutsch** · [Русский](README-ru.md)

</div>

`dsh-forge-bitbucket` (Cordis ID: `perrylink-forge-bitbucket`) implementiert `ForgeProvider` von DSH 0.4.x für Bitbucket Cloud (`bitbucket.org`, REST API 2.0). Es löst 12-stellige Kurz-Hashes per LRU-Cache in vollständige SHAs auf, prüft `mergeability/checks`, folgt fixierten Diff-Links und pollt asynchrone HTTP-`202`-Merges.

## Kernfunktionen

- **Vollständige `ForgeProvider`-API**: Unterstützt PR-Abfragen, Diffs, Dateien, `markReady` und `merge`.
- **Optionale Erweiterungen**: Implementiert `fetchChecks`, `readDescription` und `snapshotBatchSize`.
- **Bitbucket-Cloud-Spezifika**: Kurz-SHA-Auflösung, `mergeability/checks`, vertrauenswürdige `links.diff`-/ `links.diffstat`-Endpunkte und `202`-Merge-Polling.
- **Moderne Authentifizierung**: Unterstützt `bearer` (`BITBUCKET_TOKEN`, Standard) und `basic` (`BITBUCKET_EMAIL` + API-Token); veraltete App-Passwörter werden abgelehnt.

## Integrationsfläche

| Ebene | Unterstützte Methoden | Zweck |
| --- | --- | --- |
| URL-Auflösung | `repositoryFromRemote`, `changeRequestFromUrl`, `changeRequestUrl` | Normalisiert `bitbucket.org`-Remotes und PR-Links. |
| PR-Lesen & Dateien | `fetch`, `findByHead`, `readiness`, `diff`, `fileText`, `fileUrl` | Liest PR-Status, `mergeability/checks`, Diffs und Dateien. |
| PR-Schreiben | `markReady`, `merge` | Aktiviert Entwürfe und führt Merges mit `202`-Polling aus. |
| Erweiterungen | `fetchChecks`, `readDescription`, `snapshotBatchSize` | Liefert Commit-Status, Beschreibungen und Batch-Größe. |

## Installation

Voraussetzungen: DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`, Node.js `^24.22.3 || >=26.13.1` (reines ESM, keine Laufzeitabhängigkeiten).

```bash
dsh plugin --profile <name> add dsh-forge-bitbucket
```

Exportieren Sie `BITBUCKET_TOKEN` für `bearer` oder konfigurieren Sie `authMode: "basic"` mit `BITBUCKET_EMAIL` und einem Atlassian-API-Token.

## Konfiguration

| Schlüssel | Standard | Beschreibung |
| --- | --- | --- |
| `hosts` | `["bitbucket.org"]` | Erlaubte Bitbucket-Cloud-Hosts. |
| `tokenEnv` | `"BITBUCKET_TOKEN"` | Umgebungsvariable für das Zugriffstoken. |
| `authMode` | `"bearer"` | Authentifizierungsmodus: `"bearer"` oder `"basic"`. |
| `emailEnv` | `"BITBUCKET_EMAIL"` | Umgebungsvariable für die Atlassian-E-Mail im Modus `"basic"`. |
| `apiBaseUrl` | `undefined` | Optionale benutzerdefinierte REST-API-Basis-URL. |
| `timeoutMs` | `15000` | HTTP-Timeout pro Anfrage (ms). |

Polling-, Cache- und Paginierungsoptionen siehe [docs/configuration.md](docs/configuration.md).

## Sicherheit und Datenschutz

- **Nur moderne Zugangsdaten**: Eingestellte App-Passwörter werden nicht unterstützt; Tokens erscheinen nie in URLs oder Logs.
- **Fixierte Diff-Endpunkte**: Folgt ausschließlich `links.diff` und `links.diffstat` auf vertrauenswürdigen Bitbucket-API-Hosts.
- **Prüfgrenze**: Lokale Mock-Tests, echte `ForgeService`-Integration und anonyme Lese-Probe bestehen; authentifizierte Live-Schreibvorgänge wurden noch nicht getestet.

## Dokumentation und Lizenz

- Marktübersicht (Chinesisch): [docs/MARKET-zh.md](docs/MARKET-zh.md)
- Marktübersicht (Englisch): [docs/MARKET-en.md](docs/MARKET-en.md)
- Screenshot-Storyboard: [docs/SCREENSHOT-STORYBOARD.md](docs/SCREENSHOT-STORYBOARD.md)
- Konfiguration & Ökosystem: [docs/configuration.md](docs/configuration.md) · [docs/family.md](docs/family.md)
- Lizenz: Apache-2.0, siehe [LICENSE](LICENSE)
