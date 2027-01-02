<div align="center">

# dsh-forge-bitbucket

**Провайдер Forge для Bitbucket Cloud (bitbucket.org, REST API 2.0) в DSH 0.4.x**

DSH 0.4.x · v0.1.7 · Forge Provider · Без зависимостей времени выполнения

[简体中文](README.md) · [English](README-en.md) · [繁體中文](README-zh-TW.md) · [日本語](README-ja.md) · [한국어](README-ko.md) · [हिन्दी](README-hi.md) · [Español](README-es.md) · [Português](README-pt.md) · [Français](README-fr.md) · [Deutsch](README-de.md) · **Русский**

</div>

`dsh-forge-bitbucket` (Cordis ID: `perrylink-forge-bitbucket`) реализует `ForgeProvider` DSH 0.4.x для Bitbucket Cloud (`bitbucket.org`, REST API 2.0). Автоматически разворачивает 12-символьные хэши коммитов в полные SHA через LRU-кэш, проверяет `mergeability/checks`, использует проверенные diff-ссылки и опрашивает асинхронные слияния HTTP `202`.

## Ключевые возможности

- **Полный интерфейс `ForgeProvider`**: реализует чтение PR, диффов, файлов, `markReady` и `merge`.
- **Опциональные расширения**: поддерживает `fetchChecks`, `readDescription` и `snapshotBatchSize`.
- **Особенности Bitbucket Cloud**: раскрытие коротких SHA, `mergeability/checks`, закреплённые ссылки `links.diff` / `links.diffstat` и опрос слияний `202`.
- **Современная аутентификация**: поддерживает `bearer` (`BITBUCKET_TOKEN`, по умолчанию) и `basic` (`BITBUCKET_EMAIL` + API-токен), отклоняя устаревшие пароли приложений.

## Поверхность интеграции

| Слой | Методы | Назначение |
| --- | --- | --- |
| Разбор URL | `repositoryFromRemote`, `changeRequestFromUrl`, `changeRequestUrl` | Нормализует адреса и ссылки `bitbucket.org`. |
| Чтение и файлы | `fetch`, `findByHead`, `readiness`, `diff`, `fileText`, `fileUrl` | Получает статус PR, `mergeability/checks`, диффы и файлы. |
| Запись | `markReady`, `merge` | Снимает статус черновика и выполняет слияние с опросом `202`. |
| Расширения | `fetchChecks`, `readDescription`, `snapshotBatchSize` | Возвращает статусы коммитов, описание и размер пакета. |

## Установка

Требования: DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`, Node.js `^24.22.3 || >=26.13.1` (чистый ESM, без зависимостей времени выполнения).

```bash
dsh plugin --profile <name> add dsh-forge-bitbucket
```

Экспортируйте `BITBUCKET_TOKEN` для режима `bearer`, либо укажите `authMode: "basic"` с `BITBUCKET_EMAIL` и API-токеном Atlassian.

## Конфигурация

| Ключ | По умолчанию | Описание |
| --- | --- | --- |
| `hosts` | `["bitbucket.org"]` | Разрешённые хосты Bitbucket Cloud. |
| `tokenEnv` | `"BITBUCKET_TOKEN"` | Переменная окружения с токеном доступа. |
| `authMode` | `"bearer"` | Режим аутентификации: `"bearer"` или `"basic"`. |
| `emailEnv` | `"BITBUCKET_EMAIL"` | Переменная с email Atlassian для режима `"basic"`. |
| `apiBaseUrl` | `undefined` | Пользовательский базовый URL REST API. |
| `timeoutMs` | `15000` | Таймаут HTTP-запроса (мс). |

Параметры опроса, кэша и пагинации см. в [docs/configuration.md](docs/configuration.md).

## Безопасность и конфиденциальность

- **Только современные учётные данные**: устаревшие пароли приложений не поддерживаются; токены не попадают в URL и логи.
- **Закреплённые diff-эндпоинты**: переходит только по `links.diff` и `links.diffstat` на доверенных хостах Bitbucket API.
- **Граница проверки**: локальные mock-тесты, интеграция с `ForgeService` и анонимная проверка чтения пройдены; боевые операции записи не тестировались.

## Документация и лицензия

- Описание для маркета (кит.): [docs/MARKET-zh.md](docs/MARKET-zh.md)
- Описание для маркета (англ.): [docs/MARKET-en.md](docs/MARKET-en.md)
- План скриншотов: [docs/SCREENSHOT-STORYBOARD.md](docs/SCREENSHOT-STORYBOARD.md)
- Настройка и экосистема: [docs/configuration.md](docs/configuration.md) · [docs/family.md](docs/family.md)
- Лицензия: Apache-2.0, см. [LICENSE](LICENSE)
