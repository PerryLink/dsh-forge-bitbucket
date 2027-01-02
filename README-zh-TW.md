<div align="center">

# dsh-forge-bitbucket

**面向 DSH 0.4.x 的 Bitbucket Cloud（bitbucket.org，REST API 2.0）程式碼託管轉接器**

DSH 0.4.x · v0.1.7 · Forge Provider · 零執行期依賴

[简体中文](README.md) · [English](README-en.md) · **繁體中文** · [日本語](README-ja.md) · [한국어](README-ko.md) · [हिन्दी](README-hi.md) · [Español](README-es.md) · [Português](README-pt.md) · [Français](README-fr.md) · [Deutsch](README-de.md) · [Русский](README-ru.md)

</div>

`dsh-forge-bitbucket`（Cordis ID：`perrylink-forge-bitbucket`）為 DSH 0.4.x 的 `ctx.forge` 註冊表實作 Bitbucket Cloud（`bitbucket.org`，REST API 2.0）轉接器，自動補全 12 位短提交雜湊為 40 位完整 SHA（LRU 快取）、查詢 `mergeability/checks` 並支援 HTTP `202` 非同步合併輪詢。

## 核心能力

- **完整 `ForgeProvider` 介面**：實作 PR 讀取、差異、檔案內容、`markReady` 與 `merge`。
- **檢查與描述擴充**：支援 `fetchChecks`、`readDescription` 與 `snapshotBatchSize`。
- **Bitbucket Cloud 細節處理**：自動展開短雜湊、跟隨受信任 `links.diff` / `links.diffstat` 端點並輪詢 `202` 非同步合併。
- **現代驗證模式**：支援 `bearer`（預設 `BITBUCKET_TOKEN`）與 `basic`（`BITBUCKET_EMAIL` + 作用域 API Token），拒絕已退役的舊版 App Password。

## 整合能力一覽

| 整合層 | 支援方法 | 說明 |
| --- | --- | --- |
| 座標解析 | `repositoryFromRemote`、`changeRequestFromUrl`、`changeRequestUrl` | 正規化 `bitbucket.org` 遠端位址與 PR 連結。 |
| 唯讀查詢 | `fetch`、`findByHead`、`readiness`、`diff`、`fileText`、`fileUrl` | 查詢 PR 狀態、`mergeability/checks`、差異與檔案。 |
| 寫入操作 | `markReady`、`merge` | 標記草稿 PR 就緒並執行合併（含 `202` 非同步輪詢）。 |
| 可選擴充 | `fetchChecks`、`readDescription`、`snapshotBatchSize` | 提供提交狀態檢查、PR 描述與批次大小控制。 |

## 安裝

環境需求：DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`，Node.js `^24.22.3 || >=26.13.1`（純 ESM，零執行期依賴）。

```bash
dsh plugin --profile <name> add dsh-forge-bitbucket
```

請匯出 `BITBUCKET_TOKEN`（預設 `bearer` 模式），或於 `basic` 模式設定 `BITBUCKET_EMAIL` 與作用域 API Token。

## 配置說明

| 鍵 | 預設值 | 說明 |
| --- | --- | --- |
| `hosts` | `["bitbucket.org"]` | 允許匹配的 Bitbucket Cloud 主機清單。 |
| `tokenEnv` | `"BITBUCKET_TOKEN"` | 存放 Bitbucket 存取權杖的環境變數名稱。 |
| `authMode` | `"bearer"` | 驗證模式，可選 `"bearer"` 或 `"basic"`。 |
| `emailEnv` | `"BITBUCKET_EMAIL"` | `basic` 模式存放 Atlassian 帳號信箱的環境變數。 |
| `apiBaseUrl` | `undefined` | 可選自訂 REST API 基礎位址。 |
| `timeoutMs` | `15000` | 單次 API 請求逾時時間（毫秒）。 |

其餘輪詢、快取與分頁選項見 [docs/configuration.md](docs/configuration.md)。

## 安全與隱私邊界

- **僅支援現代憑證**：拒絕已退役的舊版 App Password；權杖不進入 URL 或日誌。
- **固定差異端點校驗**：僅跟隨受信任 Bitbucket API 主機上的 `links.diff` 與 `links.diffstat`。
- **驗證邊界**：本地 Mock 測試、真實 `ForgeService` 整合測試與公開唯讀探測皆已通過；正式工作區寫入操作尚未驗證，請先於測試倉驗證。

## 文件與授權

- 簡體中文市場說明：[docs/MARKET-zh.md](docs/MARKET-zh.md)
- English Market Brief: [docs/MARKET-en.md](docs/MARKET-en.md)
- 截圖分鏡與擷取規劃：[docs/SCREENSHOT-STORYBOARD.md](docs/SCREENSHOT-STORYBOARD.md)
- 詳細設定與家族生態：[docs/configuration.md](docs/configuration.md) · [docs/family.md](docs/family.md)
- 授權條款：Apache-2.0，見 [LICENSE](LICENSE)
