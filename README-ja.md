<div align="center">

# dsh-forge-bitbucket

**DSH 0.4.x 向け Bitbucket Cloud（bitbucket.org, REST API 2.0）Forge プロバイダプラグイン**

DSH 0.4.x · v0.1.8 · Forge Provider · ランタイム依存なし

[简体中文](README.md) · [English](README-en.md) · [繁體中文](README-zh-TW.md) · **日本語** · [한국어](README-ko.md) · [हिन्दी](README-hi.md) · [Español](README-es.md) · [Português](README-pt.md) · [Français](README-fr.md) · [Deutsch](README-de.md) · [Русский](README-ru.md)

</div>

`dsh-forge-bitbucket`（Cordis ID：`perrylink-forge-bitbucket`）は、DSH 0.4.x の `ctx.forge` 向け Bitbucket Cloud（`bitbucket.org`, REST API 2.0）プロバイダです。12 桁短縮コミットハッシュの完全 SHA 展開（LRU キャッシュ）、`mergeability/checks` 照会、HTTP `202` 非同期マージポーリングを透過的に処理します。

## 主な機能

- **必須 `ForgeProvider` API 完備**：PR 参照、差分、ファイル取得、`markReady`、`merge` をすべて実装しています。
- **拡張フック対応**：`fetchChecks`、`readDescription`、`snapshotBatchSize` を提供します。
- **Bitbucket 固有仕様への対応**：短縮 SHA 展開、ピン留めされた `links.diff` / `links.diffstat` 追跡、`202 Accepted` 非同期マージ完了待機を行います。
- **最新認証モード**：`bearer`（標準 `BITBUCKET_TOKEN`）と `basic`（`BITBUCKET_EMAIL` + API トークン）に対応し、廃止済みアプリパスワードを拒否します。

## 統合インタフェース

| レイヤ | 対応メソッド | 説明 |
| --- | --- | --- |
| 座標解析 | `repositoryFromRemote`, `changeRequestFromUrl`, `changeRequestUrl` | `bitbucket.org` リモートと PR URL を正規化します。 |
| 読取・ファイル | `fetch`, `findByHead`, `readiness`, `diff`, `fileText`, `fileUrl` | PR 状態・`mergeability/checks`・差分・ファイルを取得します。 |
| 書込操作 | `markReady`, `merge` | ドラフト解除と非同期ポーリング付きマージを実行します。 |
| 任意拡張 | `fetchChecks`, `readDescription`, `snapshotBatchSize` | コミットステータス・説明・バッチ幅を提供します。 |

## インストール

動作要件：DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`、Node.js `^24.22.3 || >=26.13.1`（純 ESM、ランタイム依存なし）。

```bash
dsh plugin --profile <name> add dsh-forge-bitbucket
```

標準の `bearer` 認証では `BITBUCKET_TOKEN` を設定してください。`basic` モードでは `BITBUCKET_EMAIL` とスコープ付き API トークンを使用します。

## 設定

| キー | デフォルト | 説明 |
| --- | --- | --- |
| `hosts` | `["bitbucket.org"]` | 許可する Bitbucket Cloud ホスト一覧。 |
| `tokenEnv` | `"BITBUCKET_TOKEN"` | アクセストークンを格納する環境変数名。 |
| `authMode` | `"bearer"` | 認証方式（`"bearer"` または `"basic"`）。 |
| `emailEnv` | `"BITBUCKET_EMAIL"` | `basic` モード時の Atlassian メール環境変数名。 |
| `apiBaseUrl` | `undefined` | テスト・ゲートウェイ用のカスタム REST API ベース URL。 |
| `timeoutMs` | `15000` | リクエストごとの HTTP タイムアウト（ミリ秒）。 |

ポーリング・キャッシュ・ページング設定は [docs/configuration.md](docs/configuration.md) を参照してください。

## セキュリティとプライバシー

- **最新認証情報のみ許可**：廃止された旧アプリパスワードは非対応です。トークンは URL・ログへ出力されません。
- **信頼エンドポイント制限**：信頼された Bitbucket API ホストの `links.diff` / `links.diffstat` のみを追跡します。
- **検証範囲**：モックテスト・実 `ForgeService` 結合テスト・匿名読取プローブは合格済み。実ワークスペースへの書込は未検証のため事前にテストリポジトリで確認してください。

## ドキュメントとライセンス

- 中国語マーケット概要：[docs/MARKET-zh.md](docs/MARKET-zh.md)
- 英語マーケット概要：[docs/MARKET-en.md](docs/MARKET-en.md)
- スクリーンショット計画：[docs/SCREENSHOT-STORYBOARD.md](docs/SCREENSHOT-STORYBOARD.md)
- 設定詳細・エコシステム：[docs/configuration.md](docs/configuration.md) · [docs/family.md](docs/family.md)
- ライセンス：Apache-2.0（[LICENSE](LICENSE) 参照）
