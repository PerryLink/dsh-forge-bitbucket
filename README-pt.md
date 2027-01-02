<div align="center">

# dsh-forge-bitbucket

**Provedor Forge do Bitbucket Cloud (bitbucket.org, REST API 2.0) para DSH 0.4.x**

DSH 0.4.x · v0.1.7 · Forge Provider · Zero dependências em runtime

[简体中文](README.md) · [English](README-en.md) · [繁體中文](README-zh-TW.md) · [日本語](README-ja.md) · [한국어](README-ko.md) · [हिन्दी](README-hi.md) · [Español](README-es.md) · **Português** · [Français](README-fr.md) · [Deutsch](README-de.md) · [Русский](README-ru.md)

</div>

`dsh-forge-bitbucket` (Cordis ID: `perrylink-forge-bitbucket`) implementa `ForgeProvider` do DSH 0.4.x para o Bitbucket Cloud (`bitbucket.org`, REST API 2.0). Expande hashes curtos de 12 caracteres em SHAs completos com cache LRU, consulta `mergeability/checks`, segue endpoints de diff fixados e monitora merges assíncronos HTTP `202`.

## Recursos principais

- **Contrato `ForgeProvider` completo**: Implementa leitura de PRs, diffs, arquivos, `markReady` e `merge`.
- **Extensões opcionais**: Oferece `fetchChecks`, `readDescription` e `snapshotBatchSize`.
- **Adaptação ao Bitbucket Cloud**: Expansão de hashes curtos, `mergeability/checks`, links `links.diff` / `links.diffstat` confiáveis e polling de merge `202`.
- **Autenticação moderna**: Suporta `bearer` (`BITBUCKET_TOKEN`, padrão) e `basic` (`BITBUCKET_EMAIL` + API token), rejeitando app passwords legadas.

## Superfície de integração

| Camada | Métodos suportados | Finalidade |
| --- | --- | --- |
| Análise de URL | `repositoryFromRemote`, `changeRequestFromUrl`, `changeRequestUrl` | Normaliza remotos e links de `bitbucket.org`. |
| Leitura e arquivos | `fetch`, `findByHead`, `readiness`, `diff`, `fileText`, `fileUrl` | Consulta estado do PR, `mergeability/checks`, diffs e arquivos. |
| Escrita | `markReady`, `merge` | Ativa rascunhos e executa merges com polling `202`. |
| Extensões | `fetchChecks`, `readDescription`, `snapshotBatchSize` | Expõe status de commit, descrições e tamanho de lote. |

## Instalação

Requisitos: DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`, Node.js `^24.22.3 || >=26.13.1` (ESM puro, zero dependências em runtime).

```bash
dsh plugin --profile <name> add dsh-forge-bitbucket
```

Exporte `BITBUCKET_TOKEN` para `bearer` padrão, ou configure `authMode: "basic"` com `BITBUCKET_EMAIL` e token API da Atlassian.

## Configuração

| Chave | Padrão | Descrição |
| --- | --- | --- |
| `hosts` | `["bitbucket.org"]` | Hosts permitidos do Bitbucket Cloud. |
| `tokenEnv` | `"BITBUCKET_TOKEN"` | Variável de ambiente contendo o token de acesso. |
| `authMode` | `"bearer"` | Modo de autenticação: `"bearer"` ou `"basic"`. |
| `emailEnv` | `"BITBUCKET_EMAIL"` | Variável do e-mail Atlassian no modo `"basic"`. |
| `apiBaseUrl` | `undefined` | URL base REST personalizada para testes ou gateways. |
| `timeoutMs` | `15000` | Tempo limite HTTP por requisição (ms). |

Veja opções de polling, cache e paginação em [docs/configuration.md](docs/configuration.md).

## Segurança e privacidade

- **Apenas credenciais modernas**: App passwords legadas descontinuadas não são suportadas; tokens não aparecem em URLs ou logs.
- **Endpoints de diff fixados**: Segue apenas `links.diff` e `links.diffstat` em hosts confiáveis da API Bitbucket.
- **Fronteira de verificação**: Testes locais mock, integração real com `ForgeService` e sonda anônima somente leitura passam; escritas autenticadas ao vivo ainda não foram verificadas.

## Documentação e licença

- Resumo de mercado (chinês): [docs/MARKET-zh.md](docs/MARKET-zh.md)
- Resumo de mercado (inglês): [docs/MARKET-en.md](docs/MARKET-en.md)
- Roteiro de capturas: [docs/SCREENSHOT-STORYBOARD.md](docs/SCREENSHOT-STORYBOARD.md)
- Configuração e ecossistema: [docs/configuration.md](docs/configuration.md) · [docs/family.md](docs/family.md)
- Licença: Apache-2.0, consulte [LICENSE](LICENSE)
