# dsh-forge-bitbucket 截图分镜与采集规划

> 约定：本仓库仅在 `docs/SCREENSHOT-STORYBOARD.md` 中规划真实 1440×900 脱敏截图方案；在真实 PNG 落盘前，不在 11 语 README 中嵌入占位 `<img>`。

## 采集目录与分辨率

- 临时采集目录：`C:\dshcap\dsh-forge-bitbucket\`
- 统一分辨率：`1440×900`（PNG，脱敏或本地 Mock 数据）

## 分镜清单

| 编号 | 文件名建议 | 场景与画面焦点 | 脱敏要求 |
| --- | --- | --- | --- |
| Shot 1 | `01-pr-mergeability-checks.png` | DSH 会话查询 Bitbucket Cloud 分支 PR 状态、`mergeability/checks` 与提交状态汇总 | 使用虚构仓库 `acme/widgets`，隐藏真实令牌与邮箱 |
| Shot 2 | `02-diffstat-and-sha.png` | 展示 12 位短哈希自动补全为完整 SHA 后的 diffstat 与文件内容预览 | 不出现私有代码或真实提交者邮箱 |
| Shot 3 | `03-auth-mode-config.png` | 展示 `cordis.patch.yml` 中 `bearer` / `basic` 两种现代鉴权配置示例 | 仅显示环境变量名，不暴露真实凭据 |
