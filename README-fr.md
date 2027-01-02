<div align="center">

# dsh-forge-bitbucket

**Fournisseur Forge Bitbucket Cloud (bitbucket.org, REST API 2.0) pour DSH 0.4.x**

DSH 0.4.x · v0.1.7 · Forge Provider · Zéro dépendance runtime

[简体中文](README.md) · [English](README-en.md) · [繁體中文](README-zh-TW.md) · [日本語](README-ja.md) · [한국어](README-ko.md) · [हिन्दी](README-hi.md) · [Español](README-es.md) · [Português](README-pt.md) · **Français** · [Deutsch](README-de.md) · [Русский](README-ru.md)

</div>

`dsh-forge-bitbucket` (Cordis ID : `perrylink-forge-bitbucket`) implémente `ForgeProvider` de DSH 0.4.x pour Bitbucket Cloud (`bitbucket.org`, REST API 2.0). Il résout les empreintes courtes de 12 caractères en SHA complets avec cache LRU, interroge `mergeability/checks`, suit des liens diff épinglés et surveille les fusions asynchrones HTTP `202`.

## Fonctionnalités clés

- **Contrat `ForgeProvider` complet** : Implémente lecture de PR, diffs, fichiers, `markReady` et `merge`.
- **Extensions optionnelles** : Prend en charge `fetchChecks`, `readDescription` et `snapshotBatchSize`.
- **Spécificités Bitbucket Cloud** : Résolution de SHA courts, `mergeability/checks`, liens `links.diff` / `links.diffstat` épinglés et suivi de fusion `202`.
- **Authentification moderne** : Prend en charge `bearer` (`BITBUCKET_TOKEN`, par défaut) et `basic` (`BITBUCKET_EMAIL` + jeton API), en rejetant les anciens mots de passe d'application.

## Surface d'intégration

| Couche | Méthodes prises en charge | Rôle |
| --- | --- | --- |
| Analyse d'URL | `repositoryFromRemote`, `changeRequestFromUrl`, `changeRequestUrl` | Normalise les distants et liens `bitbucket.org`. |
| Lecture & fichiers | `fetch`, `findByHead`, `readiness`, `diff`, `fileText`, `fileUrl` | Consulte l'état des PR, `mergeability/checks`, diffs et fichiers. |
| Écriture | `markReady`, `merge` | Passe un brouillon en prêt et exécute les fusions avec suivi `202`. |
| Extensions | `fetchChecks`, `readDescription`, `snapshotBatchSize` | Expose les statuts de commit, descriptions et taille des lots. |

## Installation

Prérequis : DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`, Node.js `^24.22.3 || >=26.13.1` (ESM pur, zéro dépendance runtime).

```bash
dsh plugin --profile <name> add dsh-forge-bitbucket
```

Exportez `BITBUCKET_TOKEN` pour le mode `bearer` par défaut, ou configurez `authMode: "basic"` avec `BITBUCKET_EMAIL` et un jeton API Atlassian.

## Configuration

| Clé | Valeur par défaut | Description |
| --- | --- | --- |
| `hosts` | `["bitbucket.org"]` | Hôtes Bitbucket Cloud autorisés. |
| `tokenEnv` | `"BITBUCKET_TOKEN"` | Variable d'environnement contenant le jeton d'accès. |
| `authMode` | `"bearer"` | Mode d'authentification : `"bearer"` ou `"basic"`. |
| `emailEnv` | `"BITBUCKET_EMAIL"` | Variable pour l'e-mail Atlassian en mode `"basic"`. |
| `apiBaseUrl` | `undefined` | URL REST personnalisée pour tests ou passerelles. |
| `timeoutMs` | `15000` | Délai d'expiration HTTP par requête (ms). |

Voir [docs/configuration.md](docs/configuration.md) pour le polling, le cache et la pagination.

## Sécurité et confidentialité

- **Identifiants modernes uniquement** : Les anciens mots de passe d'application retirés ne sont pas pris en charge ; les jetons restent hors URL et journaux.
- **Liens diff épinglés** : Suit uniquement `links.diff` et `links.diffstat` sur les hôtes API Bitbucket de confiance.
- **Périmètre de vérification** : Les tests mock locaux, l'intégration `ForgeService` et une sonde anonyme en lecture seule réussissent ; les écritures authentifiées en direct n'ont pas encore été testées.

## Documentation et licence

- Présentation marché (chinois) : [docs/MARKET-zh.md](docs/MARKET-zh.md)
- Présentation marché (anglais) : [docs/MARKET-en.md](docs/MARKET-en.md)
- Scénario de captures : [docs/SCREENSHOT-STORYBOARD.md](docs/SCREENSHOT-STORYBOARD.md)
- Configuration et écosystème : [docs/configuration.md](docs/configuration.md) · [docs/family.md](docs/family.md)
- Licence : Apache-2.0, voir [LICENSE](LICENSE)
