<div align="center">

# dsh-forge-bitbucket

**Proveedor Forge de Bitbucket Cloud (bitbucket.org, REST API 2.0) para DSH 0.4.x**

DSH 0.4.x · v0.1.8 · Forge Provider · Sin dependencias en ejecución

[简体中文](README.md) · [English](README-en.md) · [繁體中文](README-zh-TW.md) · [日本語](README-ja.md) · [한국어](README-ko.md) · [हिन्दी](README-hi.md) · **Español** · [Português](README-pt.md) · [Français](README-fr.md) · [Deutsch](README-de.md) · [Русский](README-ru.md)

</div>

`dsh-forge-bitbucket` (Cordis ID: `perrylink-forge-bitbucket`) implementa `ForgeProvider` de DSH 0.4.x para Bitbucket Cloud (`bitbucket.org`, REST API 2.0). Resuelve hashes cortos de 12 caracteres a SHAs completos con caché LRU, evalúa `mergeability/checks`, sigue enlaces diff fijados y sondea fusiones asíncronas HTTP `202`.

## Capacidades principales

- **Contrato `ForgeProvider` completo**: Implementa lectura de PR, diffs, archivos, `markReady` y `merge`.
- **Extensiones opcionales**: Incluye `fetchChecks`, `readDescription` y `snapshotBatchSize`.
- **Adaptación a Bitbucket Cloud**: Expansión de hashes cortos, `mergeability/checks`, enlaces `links.diff` / `links.diffstat` fijados y sondeo de fusiones `202`.
- **Autenticación moderna**: Soporta `bearer` (`BITBUCKET_TOKEN`, por defecto) y `basic` (`BITBUCKET_EMAIL` + token API con alcance), rechazando contraseñas de aplicación heredadas.

## Superficie de integración

| Capa | Métodos soportados | Propósito |
| --- | --- | --- |
| Resolución de URL | `repositoryFromRemote`, `changeRequestFromUrl`, `changeRequestUrl` | Normaliza remotos y enlaces de `bitbucket.org`. |
| Lectura y archivos | `fetch`, `findByHead`, `readiness`, `diff`, `fileText`, `fileUrl` | Consulta estado del PR, `mergeability/checks`, diffs y archivos. |
| Escritura | `markReady`, `merge` | Activa borradores y ejecuta fusiones con sondeo `202`. |
| Extensiones | `fetchChecks`, `readDescription`, `snapshotBatchSize` | Expone estados de commit, descripciones y tamaño de lote. |

## Instalación

Requisitos: DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`, Node.js `^24.22.3 || >=26.13.1` (ESM puro, cero dependencias en ejecución).

```bash
dsh plugin --profile <name> add dsh-forge-bitbucket
```

Exporte `BITBUCKET_TOKEN` para el modo `bearer` por defecto, o configure `authMode: "basic"` con `BITBUCKET_EMAIL` y un token API de Atlassian.

## Configuración

| Clave | Valor por defecto | Descripción |
| --- | --- | --- |
| `hosts` | `["bitbucket.org"]` | Hosts permitidos de Bitbucket Cloud. |
| `tokenEnv` | `"BITBUCKET_TOKEN"` | Variable de entorno que contiene el token de acceso. |
| `authMode` | `"bearer"` | Modo de autenticación: `"bearer"` o `"basic"`. |
| `emailEnv` | `"BITBUCKET_EMAIL"` | Variable para el correo de Atlassian en modo `"basic"`. |
| `apiBaseUrl` | `undefined` | URL base REST personalizada para pruebas o pasarelas. |
| `timeoutMs` | `15000` | Tiempo de espera HTTP por solicitud (ms). |

Consulte opciones de sondeo, caché y paginación en [docs/configuration.md](docs/configuration.md).

## Seguridad y privacidad

- **Solo credenciales modernas**: Las contraseñas de aplicación retiradas no están soportadas; los tokens nunca aparecen en URLs ni logs.
- **Enlaces diff fijados**: Solo sigue `links.diff` y `links.diffstat` en hosts de API Bitbucket confiables.
- **Límite de verificación**: Pasan pruebas mock locales, integración real con `ForgeService` y sondeo anónimo de solo lectura; las escrituras autenticadas en vivo aún no se han verificado.

## Documentación y licencia

- Resumen de mercado (chino): [docs/MARKET-zh.md](docs/MARKET-zh.md)
- Resumen de mercado (inglés): [docs/MARKET-en.md](docs/MARKET-en.md)
- Guion de capturas: [docs/SCREENSHOT-STORYBOARD.md](docs/SCREENSHOT-STORYBOARD.md)
- Configuración y ecosistema: [docs/configuration.md](docs/configuration.md) · [docs/family.md](docs/family.md)
- Licencia: Apache-2.0, ver [LICENSE](LICENSE)
