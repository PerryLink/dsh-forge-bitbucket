# dsh-forge-bitbucket

> **状态（2026-12-18，包版本 0.1.3）**：本地实现与测试完成，DSH `0.3.0-rc.4` 兼容/验证轮，`npm test` **58/58 通过**。发布口径：**0.1.3 由 2026-12-18-rc4 发布流程首发到 npm**；首版采用 token bootstrap（有效 `NPM_TOKEN`），后续版本走 OIDC Trusted Publishing（需在 npm 包设置配置 trusted publisher: repo=PerryLink/dsh-forge-bitbucket, workflow=release.yml, environment 空, permission=publish；本仓已含 `.github/workflows/release.yml`（当前版本存在性 guard + OIDC，见 PUBLISHING.md））。2026-12-19 发布前 npm registry 查询为 **404**。
>
> DeepSeek Harness **0.3.x** 的 **Bitbucket Cloud** forge provider：**provider 库 + Cordis 插件包装**。契约按 DSH **0.3.0-rc.3** 实现，rc.3 → rc.4 的 `types.ts`/`keys.ts` diff 为空，并已在 **0.3.0-rc.4** checkout 上通过真实 `ForgeService` 集成测试。
>
> 最近一次核验：DeepSeek Harness `dsh-v0.3.0-rc.4`（2026-12-18）。
>
> 本文所有“已验证”只指本地 mock 测试、真实 DSH 0.3.0-rc.3 / 0.3.0-rc.4 `ForgeService` 集成测试，以及 **匿名只读** Bitbucket 公共 API 探针；**没有使用任何真实 Bitbucket 凭据，也没有在真实账号上执行写操作**（无凭据）。

---

## 0. 结论速览

- **官方 ForgeProvider 契约**：必需方法为 `repositoryFromRemote` / `changeRequestFromUrl` / `changeRequestUrl` / `fetch` / `findByHead` / `readiness` / `markReady` / `merge` / `diff` / `fileText` / `fileUrl`（另有 `forge` / `hosts` / `label` / `changeRequestNoun` 只读属性）。**rc.3 与 rc.4 的契约类型定义完全相同**。
- **Bitbucket Cloud API**：认证以 `Authorization: Bearer <access token>` 为主；可选 `Authorization: Basic base64(<Atlassian 账号邮箱>:<API token>)`。**app password 已不可用**：Atlassian 自 2025-09-09 起禁止新建，2026-06-09 起既有 app password 失效（当前为 2026-12-18）。注意 **API token 必须带 scope**，且 `/user` 探活需要 `read:user:bitbucket`（OAuth 为 `account`）。
- **市场**：抽样检查 npm 元数据与 GitHub 仓库（2026-12-18）**未发现**现成的 DSH experimental forge registry Bitbucket provider；但有若干**凭据/推送管理类**插件支持 Bitbucket（不是 ForgeProvider），也有 Gitee/GitCode/Gitea/Forgejo/GitLab 的社区 provider。结论是“未见现成实现”，不是“绝对空白”。
- **实现范围**：全部必需方法 + 可选 `fetchChecks`、`readDescription`、`snapshotBatchSize`；`markReady` 与 `merge` 在 mock 上验证。`readActivity`、review 读写、`commits`/`compare`/`mergeBase`、viewed、自动合并、reviewer 请求、分支更新等**未实现**（§2.2 全表）。
- **Bitbucket 特别坑**：PR 响应里的 `source.commit.hash` 是 **12 位缩写**，必须 `GET /repositories/{workspace}/{repo}/commit/{short}` 解析成完整 SHA；PR 没有 `mergeable` 字段，改用 `GET …/mergeability/checks`；diff/diffstat 由 PR 的 `links.diff` / `links.diffstat`（钉住 head/base）读取。
- **匿名真实只读冒烟（2026-12-18）**：用本 provider 无 token 读取公共仓库 `atlassian/aws-code-deploy` 的 PR #55 成功——merged 快照（head 解析、1 条 SUCCESSFUL commit status、reviewers、diffstat 6/2）、`diff`、`fileText('bitbucket-pipelines.yml')`、`readDescription` 全部正常。**未做任何真实写操作。**
- **测试**：**58/58 通过**（7 个 suite；2026-12-18 在 DSH `0.3.0-rc.4` checkout 上复跑）；mock 只访问 `127.0.0.1`；含 8 项真实 DSH `ForgeService` + Cordis 集成测试（`test/plugin.test.mjs`）。无凭据、无真实网络、无真实 `~/.dsh` 改动。
- **未验证**：任何真实 Bitbucket 账号上的读/写；API token/Basic 鉴权；draft PUT 的真实响应；merge queue/202 异步路径；DSH Web UI 面板渲染；真实 profile 安装（本会话未做隔离 `DSH_HOME` 冒烟）。

---

## 1. 调研与核实（2026-12-18）

### 1.1 官方 `ForgeProvider` 契约

来源：`/home/yy/deepseek-harness/packages/experimental/forge/src/types.ts`（2026-12-18 复核时 checkout 为 `0.3.0-rc.4` `9e7a095561`；最初研究基线为 `0.3.0-rc.3` `d87fa15ef2`）与 npm `@deepseek-ai/dsh-experimental-forge@0.3.0-rc.4` 的 `package/src/types.ts`。rc.3 与 rc.4 的 `types.ts`、`keys.ts` `diff` 为空。

必需方法：

| 方法 | 说明 |
|---|---|
| `repositoryFromRemote(url)` | Git remote → `ForgeRepository`（`forge` 为 `bitbucket`，`host` 为 `bitbucket.org`，`owner` 是 workspace，`name` 是 repo slug） |
| `changeRequestFromUrl(url)` | PR web URL → `ChangeRequestRef` |
| `changeRequestUrl(ref)` | 生成规范 PR URL |
| `fetch(refs, signal)` | 读取一批 PR 的完整快照；**每个 ref 一个结果**（`ChangeRequestSnapshot` 或 `ForgeFailure`） |
| `findByHead(repository, branch, signal)` | 找 head 为某分支的 **open** PR，排除默认分支与 fork |
| `readiness(host, signal)` | 当前凭据能否访问 host |
| `markReady(ref, signal)` | 草稿标记为可评审；成功返回 `undefined` |
| `merge(ref, request, signal)` | 在 `headSha` 仍匹配时合并；可返回 `ForgeActionFailure` |
| `diff(ref, headSha, signal, base?)` | 返回完整 `a/`/`b/` 统一补丁；head 不符须返回 `stale` |
| `fileText(ref, commit, path, signal)` | 读取某 commit 下某文件文本 |
| `fileUrl(ref, commit, path)` | 生成文件 web URL |

另有只读属性 `forge`、`hosts`、`label`、`changeRequestNoun`，以及可选 `snapshotBatchSize`。其余方法在接口里都带 `?`（可选）：`fetchBriefs`、`briefBatchSize`、`fetchChecks`、`readDescription`、`readActivity`、`addComment`、`submitReview`、`readReview`、`writeReview`、`changeState`、`setAutoMerge`、`commits`、`compare`、`mergeBase`、`viewedFiles`、`setViewed`、`rerunChecks`、`requestReviews`、`reviewerCandidates`、`updateBranch`、`viewer` + `listForViewer` + `countForViewer`。**省略的可选方法不会出现在类上**，DSH 注册表据此返回 `unsupported` 或对应失败；集成测试逐项断言。

**参考实现与测试模式**：`/mnt/d/Projects/dsh/_work/dsh-forge-gitee`（只读参考）使用“provider 库 + Cordis 插件包装”的 bundle 形态、`changeRequestKey` 对齐、mock HTTP 回环服务器、`dsh-host.mjs` 加载真实 DSH checkout 的集成测试。本包沿用其工程模式，但 Bitbucket 的 API、鉴权和语义差异显著（§1.4）。

### 1.2 Bitbucket Cloud API 事实与契约映射

主要依据：[Bitbucket Cloud REST API 2.0 Swagger](https://api.bitbucket.org/swagger.json)、[Pull requests API 文档](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-pullrequests/)、[Commits / diff 文档](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-commits/)、[Source 文档](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-source/)、[Users 文档](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-users/)、[Reports 文档](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-reports/)，以及 2026-12-18 对公共仓库 `atlassian/aws-code-deploy` 的**匿名只读**探测（PR #55、commit、statuses、diffstat、diff、src、mergeability、fields 扩展、`q` 过滤）。

| 主题 | Bitbucket Cloud 事实 | 契约映射 / 处理 |
|---|---|---|
| API 根 | `https://api.bitbucket.org/2.0`；仓库路径 `/repositories/{workspace}/{repo_slug}`；PR `/repositories/{workspace}/{repo_slug}/pullrequests/{id}` | `hosts` 只决定哪些 URL 归本 provider；API 主机不随 `hosts` 改变。`apiBaseUrl` 可覆盖（测试/代理）。 |
| 认证 | OAuth 2.0 access token / access token 用 `Authorization: Bearer`；Atlassian API token 用 `Basic` + **账号邮箱**（不是 Bitbucket username/昵称；也不是 token 名称）。API token 无 scope 不工作。 | `authMode: 'bearer'`（默认）或 `'basic'`；`tokenEnv` 默认 `BITBUCKET_TOKEN`；Basic 另需 `emailEnv`（默认 `BITBUCKET_EMAIL`）。 |
| app password | 新建自 2025-09-09 禁用；既有凭据自 **2026-06-09** 失效（Atlassian Support KB）。当前 2026-12-18 已不可用。 | **不实现 app password**。`authMode: 'basic'` 的语义是“Atlassian 邮箱 + API token”，不是 app password。 |
| 常用 scope | API token：`read:repository:bitbucket`（仓库/源码/diffstat）、`read:pullrequest:bitbucket`（PR/statuses/mergeability）、`write:pullrequest:bitbucket`（draft PUT / merge）、`read:user:bitbucket`（`GET /user`）。OAuth：`account`（`/user`）以及仓库/PR 读写 scope（如 `repository`、`pullrequest:write`）。 | README §3.5 列出；缺 scope 时按 401/403 分类并显示 Bitbucket 给出的 required/granted scope。 |
| PR 状态 | `OPEN` / `MERGED` / `DECLINED` / `SUPERSEDED`；`draft` 为布尔字段（PR detail/list 都带） | `OPEN→open`，`MERGED→merged`，`DECLINED`/`SUPERSEDED→closed`；`draft === true`。 |
| 草稿更新 | `PUT /repositories/{workspace}/{repo_slug}/pullrequests/{id}` 的请求体（`pullrequest` schema）含 `draft`；Swagger 及第三方文档均表明可用 `{"draft": false}` 更新。官方 operation 描述只说“branches or description”，且“an inactive reviewer blocks updates”。 | `markReady`：先读 PR；非 open → `failed`；已非草稿 → 不发写；草稿 → PUT `{"draft": false}`。**未在真实账号实测**。 |
| PR 头 SHA | PR 的 `source.commit.hash` / `destination.commit.hash` 常为 **12 位缩写**（观测值）。`GET /commit/{hash}` 返回完整 40/64 位 hash。 | 快照/合并/差异前先解析完整 head；按缩写→完整 SHA 做 LRU 缓存（`maxCachedCommits`）。`headSha` 是完整对象名。 |
| 精简字段 | 普通响应不含 `closed_on`；`destination.branch.merge_strategies` / `default_merge_strategy` 需 `fields` 扩展；`reviewers` / `participants` 只在 self URL 返回。 | 快照/合并预读带 `fields=+closed_on,+destination.branch.merge_strategies,+destination.branch.default_merge_strategy`；读取 PR detail 而非 list。 |
| 合并冲突 | PR 响应没有 `mergeable` 字段。`GET …/pullrequests/{id}/mergeability/checks` 返回 `values`（`pullrequest_state_check`、`current_user_permission_check`、`git_mergeability_check`、`standard_merge_check` 等）；每项 `status` 为 `PASSED`/`FAILED`/`PENDING`/`SKIPPED`/`UNKNOWN`，`blocking` 表示是否阻塞，`git_mergeability_check.reason` 为 `clean`/`conflicts`/`merge_impossible`。 | `mergeability`：clean→`mergeable`；conflicts/`merge_impossible`/FAILED→`conflicting`；否则 `unknown`。`mergeReady`：open 且非 draft、git 检查 PASSED clean、**无 `blocking: true`**。非 open 一律 `unknown`/`false`。该端点读失败时降级 `unknown`/`false`，不让整条快照失败。 |
| checks / statuses | 传统 Build 状态：`GET /commit/{sha}/statuses`（分页），state 为 `SUCCESSFUL`/`FAILED`/`INPROGRESS`/`STOPPED`，字段 `name`/`key`/`url`/`created_on`/`updated_on`。另有 Reports API（`/commit/{sha}/reports`，result `PASSED`/`FAILED`/`PENDING`，类型 SECURITY/COVERAGE/TEST/BUG）。 | checks = **commit statuses**（映射见 §2.3）；Reports 不映射。无 workflow/rerun 信息；`STOPPED→cancelled`，`INPROGRESS→pending`，未知 state→`pending`。 |
| 合并 | `POST …/pullrequests/{id}/merge`，JSON `{type: "pullrequest_merge_parameters", merge_strategy}`；strategy 枚举 `merge_commit`、`squash`、`fast_forward`、`squash_fast_forward`、`rebase_fast_forward`、`rebase_merge`。200 返回 PR；202 带 `Location` 指向 `merge/task-status/{task_id}`（`task_status`: `PENDING`/`SUCCESS`，失败为 error）；400 不可合并；409 引用变化；555 合并超时；503 队列不可用。**没有 expected-head 参数**。 | DSH 方法映射：`merge→merge_commit`；`squash→squash`（或 `squash_fast_forward`）；`rebase→rebase_fast_forward`（或 `rebase_merge`，最后才用 `fast_forward`，见 §2.2 注）。写前按完整 head 校验；失败/不确定后回读对账；202 轮询 task 至 `SUCCESS`（`maxMergePollMs`）。 |
| diff | PR 的 `links.diff.href` 形如 `…/diff/{workspace}/{repo}:{source}%0D{destination}?from_pullrequest_id=…&topic=true`，**钉住 head/base**；请求后 302，最终 `text/plain` 原始 diff；过大/超时返回 555。 | `diff` 先校验当前 head，再用 PR 的 `links.diff` 读取；head 不符返回 `stale`；555→`too-large`。链接必须与配置的 API 同源同路径前缀。 |
| diffstat | PR 的 `links.diffstat.href` 同样钉住 head/base；分页 JSON 的每个文件含 `lines_added`/`lines_removed`。 | 读取所有页（至 `maxDiffstatPages`）并求和为 `additions`/`deletions`；按 head 缓存。页数超限→`too-large`。 |
| 源码 | `GET /repositories/{workspace}/{repo}/{src}/{commit}/{path}`：文件返回原文；`?format=meta` 返回 JSON（`type: commit_file`/`commit_directory`，含 `size`）；目录返回 JSON 列表。 | `fileText` 先读 meta 判断类型/大小，再读 raw；目录→`not-found`；超 `maxFileBytes`→`too-large`。 |
| 按分支找 PR | `GET /repositories/{workspace}/{repo_slug}/pullrequests?state=OPEN&q=source.branch.name="<branch>"`；`GET /repositories/{workspace}/{repo_slug}` 的 `mainbranch.name` 给出默认分支。`q` 使用 Bitbucket Query Language。 | 服务端按分支过滤，客户端再校验 `state`/`source.branch.name`/`source.repository.full_name`，排除 fork；最多 `maxHeadResults` 个、最多 10 页；默认分支直接返回 `[]`。 |
| readiness | 没有 Bitbucket CLI；`GET /user` 返回当前用户，OAuth 需 `account` scope，API token 需 `read:user:bitbucket`。 | 无 token→`unauthenticated`；有 token 调 `/user`；200→`ready`；401/403→`unauthenticated`；其余→`unavailable`；`signIn: null`。**缺 `read:user` scope 时会误报未认证**，见 §5。 |
| Web URL | PR：`https://bitbucket.org/{workspace}/{repo}/pull-requests/{id}`；文件：`https://bitbucket.org/{workspace}/{repo}/src/{commit}/{path}`；仓库：`https://bitbucket.org/{workspace}/{repo}` | 按此解析/生成；`.git` 后缀、SSH/scp、http(s) 端口规则同 URL 解析器。 |

### 1.3 市场核实（2026-12-18 抽样）

方法：npm registry 元数据搜索（`dsh-forge-bitbucket`、`dsh bitbucket`、`dsh-forge` 等关键词、`npm view dsh-forge-bitbucket`）、GitHub repository search API、以及 DSH checkout 的 `packages/experimental/`。**抽样，不是全量扫描；GitHub 搜索与星标会变化；“未发现”不等于“绝对不存在”。**

| 项目 | 版本/星标（2026-12-18） | 是否 Bitbucket ForgeProvider | 备注 / URL |
|---|---|---|---|
| `dsh-forge-bitbucket`（npm） | —（**404**，2026-12-19 发布前） | — | 本包；0.1.3 由 2026-12-18-rc4 发布流程首发（首版 token bootstrap；后续 OIDC），[registry 查询](https://registry.npmjs.org/dsh-forge-bitbucket) |
| 官方 DSH forge | `@deepseek-ai/dsh-experimental-forge@0.3.0-rc.4`（core）；checkout 中 `forge-github`、`forge-gitlab` 为 `0.3.0-rc.4`（rc.3→rc.4 仅版本号变化） | **否**（无 Bitbucket） | `packages/experimental/forge`、`forge-github`、`forge-gitlab`、`forge-bundle`、`forge-session`；[npm core](https://www.npmjs.com/package/@deepseek-ai/dsh-experimental-forge) |
| OMSociety/dsh-git-forge | ★9（更新 2026-12-14） | **否**（凭据/推送管理，账号库支持 Bitbucket host） | [GitHub](https://github.com/OMSociety/dsh-git-forge) |
| `dsh-git-credentials` | 0.7.0 | **否**（加密保存 GitLab/GitHub/Gitee/Gitea/Bitbucket token 的 DSH 插件） | [npm](https://www.npmjs.com/package/dsh-git-credentials)；[repo](https://github.com/revive/dsh-git-credentials) |
| `@dsh-git/bitbucket` | 0.1.3 | **否**（gitPlatform 的 Bitbucket Cloud REST 2.0 适配器，不是 `ctx.forge` provider） | [npm](https://www.npmjs.com/package/@dsh-git/bitbucket) |
| `@dungsil/dsh-plugin-forge-gitea` / `-forgejo` | 0.2.0 | **否**（Gitea/Forgejo；锁定 0.2.x） | [npm](https://www.npmjs.com/package/@dungsil/dsh-plugin-forge-gitea) |
| `dsh-forge-gitcode` | 0.2.3 | **否**（GitCode；不兼容 0.3.x） | [npm](https://www.npmjs.com/package/dsh-forge-gitcode) |
| `dsh-forge-gitlab`（futuretea） | 0.1.3 | **否**（GitLab；社区） | [npm](https://www.npmjs.com/package/dsh-forge-gitlab) |
| maxmilian/dsh-forge | ★4 | **否**（Gitea/Forgejo 工具集） | [GitHub](https://github.com/maxmilian/dsh-forge) |
| `dsh-forge-gitee`（同工作区兄弟仓） | 本地仓，本轮只读参考；未计为市场现成能力 | **否**（Gitee） | `/mnt/d/Projects/dsh/_work/dsh-forge-gitee` |

结论：在本轮抽样范围内，**没有找到面向 DSH experimental forge registry 的现成 Bitbucket Cloud provider**；相邻的凭据/推送插件确实已支持 Bitbucket，但不能直接注册 `ctx.forge`。本项目因此仍有独立价值，但不宣称“绝对空白”。

### 1.4 与 `dsh-forge-gitee` 的关系

- **复用的模式**：bundle patch/overlay 形态、`forge-*` id 与包名约定、`changeRequestKey` 格式、URL 解析与路径编码思路、配置校验/凭据解析、failures 分类、`mapLimit` 并发控制、mock + 真实 DSH 集成测试骨架、README 的“方法矩阵/未验证清单/安全边界”写法。**没有整文件照抄**；模块边界和大量实现为 Bitbucket 重写。
- **Bitbucket 特有差异**：全局 API 主机、Bearer/Basic 两种鉴权、缩写 SHA 解析、`fields` 扩展、mergeability checks、commit statuses 分页、PR 固定 diff/diffstat 链接、src meta/raw 两步读取、draft PUT、merge 策略选择与 202 task 轮询、`q` 分支过滤、错误信封 `error.message`、HTTP 555、`closed_on` 按需读取。
- 两包可并存：provider 的 `hosts` 不重叠，DSH 注册表按 host/forge 路由。

---

## 2. 实现范围

### 2.1 包结构

```text
dsh-forge-bitbucket/
├── package.json                 # 0.1.3，type=module，MIT，engines.dsh >=0.3.0-rc.3 <0.4.0
├── cordis.patch.yml             # bundle patch：id forge-bitbucket，name dsh-forge-bitbucket
├── cordis.forge-registry.patch.yml  # 无官方 forge bundle 时的可选注册表 overlay
├── locale/{en,zh}.json
├── icon.svg
├── src/
│   ├── index.js                 # Cordis 入口（name 'forge-bitbucket'、inject ['forge']、apply）+ 库导出
│   ├── provider.js              # BitbucketProvider
│   ├── config.js                # 默认值、校验、token/email 解析
│   ├── http.js                  # Bitbucket REST 2.0 客户端、脱敏、错误分类
│   ├── failures.js              # ForgeFailure / ForgeActionFailure 映射
│   ├── mapping.js               # PR/statuses/diffstat → DSH 值
│   ├── urls.js                  # remote/PR URL 解析与校验
│   └── keys.js                  # changeRequestKey
├── test/
│   ├── mock-bitbucket.mjs       # 127.0.0.1 mock（失败/延迟/合并竞态/async task 注入）
│   ├── fixtures.mjs             # 精简但覆盖真实形状的 fixtures（缩写 SHA、fields 行为）
│   ├── urls.test.mjs
│   ├── mapping.test.mjs
│   ├── provider.test.mjs        # fetch/checks/findByHead/diff/fileText/readiness/描述/缓存
│   ├── actions.test.mjs         # markReady/merge/auth/config/脱敏/abort
│   ├── plugin.test.mjs          # 真实 DSH ForgeService + Cordis 集成
│   └── dsh-host.mjs             # 定位本地 DSH checkout（DSH_ROOT 可覆盖）
├── CHANGELOG.md
├── README.md
├── PUBLISHING.md
└── LICENSE
```

> 与 gitee 包一致：`cordis.patch.yml` 的 `id` 是 `forge-bitbucket`，`name` 使用包名 `dsh-forge-bitbucket`（Cordis Loader 通过包名解析）；Cordis 插件自身 `name` 导出为 `forge-bitbucket`。如需把 bundle 行 `name` 改成 `forge-bitbucket`，需要相应的插件别名解析配置，当前未做。

### 2.2 方法矩阵（对照 DSH 0.3.0-rc.3 / rc.4 `ForgeProvider`）

| `ForgeProvider` 成员 | 本包 | Bitbucket Cloud 实现 / 说明 |
|---|---|---|
| `forge` / `hosts` / `label` / `changeRequestNoun` | ✅ | `'bitbucket'` / `['bitbucket.org']`（可配）/ `'Bitbucket'` / `'pull-request'` |
| `repositoryFromRemote` | ✅ | https/http/ssh/git/scp；`.git` 与尾斜杠；HTTP 端口入 host，SSH 端口不入 |
| `changeRequestFromUrl` | ✅ | `https://<host>/<workspace>/<repo>/pull-requests/<n>[/…]` |
| `changeRequestUrl` | ✅ | `https://<host>/<workspace>/<repo>/pull-requests/<n>` |
| `fetch` | ✅ | PR detail（含 fields）+ 解析 head + commit statuses 第 1 页 + diffstat（按 head 缓存）+ open PR 的 mergeability checks |
| `snapshotBatchSize` | ✅ | 默认 `8` |
| `fetchChecks` | ✅（可选） | 分页读全量 commit statuses（最多 `maxChecksPages` 页，每页 100） |
| `readDescription` | ✅（可选） | PR `description`、`created_on`；`labels: []`、`images: {}`、`imagesExpireAt: null` |
| `findByHead` | ✅ | repo 默认分支；`GET …/pullrequests?state=OPEN&q=source.branch.name="…"`；客户端校验并排除 fork，最多 10 页/`maxHeadResults` |
| `readiness` | ✅ | 无 token → `unauthenticated`；有 token → `GET /user`；401/403 → `unauthenticated`；`signIn: null` |
| `markReady` | ✅ | 读 PR；非 open→failed；`draft === false`→`undefined`；`draft === true`→`PUT …/pullrequests/{id}` `{draft:false}` |
| `merge` | ✅ | 读 PR 并解析 head；已 merged 且 head 匹配→`undefined`；非 open→failed；head 不符→`stale`；按目标分支策略 `POST …/merge`；失败/不确定回读对账；202 轮询 task |
| `diff` | ✅ | 读 PR + head 校验；用 PR 的 `links.diff`（钉住 head/base）取 patch；head 不符→`stale`；555→`too-large` |
| `fileText` | ✅ | 先 `?format=meta` 判类型/大小，再取 raw；目录→`not-found`；超 `maxFileBytes`→`too-large`；`maxBytes` 限制 |
| `fileUrl` | ✅ | `https://<host>/<workspace>/<repo>/src/<commit>/<path>` |
| `viewer` + `listForViewer` + `countForViewer` | ❌ | 未实现，无跨仓 viewer 列表；`viewerSources()` 为空 |
| `fetchBriefs` / `briefBatchSize` | ❌ | 省略；注册表用 `fetch` 快照作为 brief |
| `changeState` | ❌ | 未实现；快照不带 `stateChanges`（`markReady` 单独实现） |
| `setAutoMerge` | ❌ | 未实现；快照不带 `autoMerge` |
| `readActivity` / `addComment` | ❌ | 未实现。Bitbucket API 有 activity/comments 端点，但本 MVP 不做 |
| `submitReview` / `readReview` / `writeReview` | ❌ | 未实现；注册表返回 `unsupported`（review threads/comments 未映射） |
| `commits` / `compare` / `mergeBase` | ❌ | 未实现（可按 Bitbucket commit/diff 端点扩展，但不在本轮范围）；注册表对应返回 `undefined`/`unavailable`/`unsupported` |
| `viewedFiles` / `setViewed` | ❌ | 未实现 |
| `rerunChecks` | ❌ | 未实现（Bitbucket 无 rerun 端点）；check `rerun: null`、`canRerunChecks: false` |
| `requestReviews` / `reviewerCandidates` | ❌ | 未实现；`canRequestReviews: false` |
| `updateBranch` | ❌ | 未实现；虽然 PR 的 `source.branch.sync_strategies` 会给出 `merge_commit`/`rebase`，本包没有更新分支的写路径；`branchUpdates: []` |

> 省略的可选方法**不在 provider 类上**；集成测试对这些能力逐项断言 `unsupported` / `failed` / `undefined`，见 `test/plugin.test.mjs`。

**merge 策略映射**：

| DSH `MergeMethod` | 发送给 Bitbucket 的 `merge_strategy`（优先序） | 备注 |
|---|---|---|
| `merge` | `merge_commit` | 仅在目标分支接受该策略时 |
| `squash` | `squash` → `squash_fast_forward` | 都表达“压缩为一个提交” |
| `rebase` | `rebase_fast_forward` → `rebase_merge` → `fast_forward` | **`fast_forward` 是对 DSH 方法的近似映射**：Bitbucket 没有名为 `rebase` 的策略，fast-forward 的结果是线性历史（无 merge commit），是三种 DSH 方法里最接近的。目标分支只接受 `fast_forward` 时，快照会报 `mergeMethods: ['rebase']`，合并发送 `fast_forward`。 |

目标分支的 `merge_strategies` / `default_merge_strategy` 优先；缺省时回退到配置 `mergeMethods`，合并时用默认映射（`merge_commit` / `squash` / `rebase_fast_forward`）。DSH 的 `mergeMethods` 顺序以目标分支默认策略对应的 DSH 方法开头，其余按 Bitbucket 返回顺序。

### 2.3 快照字段映射

| DSH 字段 | Bitbucket 来源 / 规则 | 备注 |
|---|---|---|
| `ref` / `url` / `title` / `author` | 请求 ref；`links.html.href`（缺失则按规范 URL 构造）；`title`；`author` 的 `username→nickname→display_name` | 缺关键字段→`unavailable`，不伪造 |
| `state` | `OPEN/MERGED/DECLINED/SUPERSEDED` | `SUPERSEDED→closed`；未知状态抛错→`unavailable` |
| `draft` | `draft === true` | |
| `headBranch` / `headSha` / `baseBranch` | `source.branch.name`；解析后的完整 `source.commit.hash`；`destination.branch.name` | `headSha` 完整 40/64 hex；与 PR 报的缩写前缀校验 |
| `baseSha` | **不出现** | PR 只报缩写；本包不再多读一次 base commit（DSH 允许省略）。`diff` 的 `base` 参数接受但不使用，因为 PR diff 链接自带目标 commit |
| `additions` / `deletions` | `links.diffstat` 分页的 `lines_added`/`lines_removed` 求和 | 按 head 缓存；diffstat 分页超限→`too-large` |
| `mergeability` | open PR：mergeability checks 的 `git_mergeability_check`；其余状态固定 `unknown` | clean→`mergeable`；conflicts/`merge_impossible`/FAILED→`conflicting`；否则 `unknown`；端点失败→`unknown`（不影响快照） |
| `mergeReady` | open && !draft && git 检查 PASSED clean && checks 非空 && 无 `blocking: true` | 依赖 mergeability 端点；读失败时保守为 `false`。包含 Bitbucket 对当前 token 身份的权限检查（匿名/无权限为 false） |
| `mergeMethods` | 目标分支默认策略 + `merge_strategies` 映射（§2.2） | 缺省回退配置；`fast_forward`→`rebase` 近似 |
| `branchUpdates` | `[]` | 无 `updateBranch` 能力 |
| `reviewDecision` | 近似：participants 有 `changes_requested`→`changes-requested`；有 requested reviewers 且全部 approved→`approved`；否则 `review-required`；无 requested reviewers→`none` | Bitbucket 无聚合 review decision；**不参与 mergeReady**，不要当作分支规则的权威结论 |
| `reviewers` | `reviewers`（requested，host 顺序）在前，之后是参与 approved/changes-requested 但未在 requested 中的账号；排除作者/重复；`user`/`bot`/`team` kind；头像 `links.avatar.href`；verdict 取 `state`/`approved`；`reviewedSha: null`；`codeOwner: false` | Bitbucket 不报每个 review 的 commit；只评论未审批的 participant 不列入；`maxReviewers` 截断 |
| `reviewersTruncated` | 映射出的 reviewer 数超过 `maxReviewers` | |
| `canRequestReviews` | `false` | 未实现 `requestReviews` |
| `checks` | 当前 head 的 commit statuses（第 1 页，≤100） | `name` 缺省用 `key`；`url` 缺省用 `links.self.href`；`workflow: null`；`rerun: null`；`startedAt=created_on`；terminal 状态 `completedAt=updated_on`，否则 `null` |
| `checksRollup` | 无→`none`；有 pending→`pending`；有 failure/cancelled→`failure`；否则 `success` | 未知 Bitbucket state 记为 `pending` |
| `checksTruncated` | 轮询只读一页：存在 `next` 或 `size > 已读` 即为 true | `fetchChecks` 翻页，受 `maxChecksPages` 限制 |
| `canRerunChecks` | `false` | 无 rerun 端点 |
| `unresolvedThreads` / `threadsTruncated` | `0` / `false` | **不读 review threads**；不能理解为“确认没有未解决评论” |
| `closingIssues` / `closingIssuesTruncated` | `[]` / `false` | 不读关闭 issue |
| `updatedAt` / `closedAt` | `updated_on`；非 open 时 `closed_on`（fields 请求）回退 `updated_on`；open 时 `null` | `closed_on` 因 fields 请求存在；没有则用 `updated_on`（近似） |
| `stateChanges` / `autoMerge` | **不出现** | 对应可选能力未实现 |

`readDescription` 的返回：`body` 为 PR `description`（Markdown 源文，可能含 HTML）；`labels: []`（Bitbucket PR 没有标签）；`images: {}`、`imagesExpireAt: null`（不重写私有图片地址）；`createdAt` 为 `created_on`。

### 2.4 写操作语义与失败映射

**读失败**（`ForgeFailure`）：

| 条件 | code |
|---|---|
| 401 / 403（非限流） | `unauthenticated` |
| 404 | `not-found` |
| 429 / 限流文案 | `rate-limited` |
| 响应超 `maxOutputBytes`、413、Bitbucket 555 | `too-large` |
| 网络/超时/5xx/JSON 解析失败 | `unavailable` |
| head 已变（`diff` / `merge` 预检） | `stale` |
| 省略的可选能力 | 由注册表返回 `unsupported` / 对应失败 |

**写前失败**（读取确认阶段）：401/403→`unauthenticated`；其他→`failed`（尚未写入）。

**写失败**：401→`unauthenticated`；4xx（400/409 等明确拒绝，且回读未显示 head 变化）→`failed`；5xx、网络、超时、解析失败、555、`ambiguous`→`unknown`。`merge` 在失败后会回读 PR 对账：已 merged 且 head 匹配→成功；merged 但 head 不同 / head 已移动→`stale`；仍 open 且 head 相同→保留原错误分类。`markReady` 没有回读对账。

**`markReady`**：读 PR → 只对 open 且 `draft === true` 发 `PUT {"draft": false}`。成功响应仍报 `draft: true` → `failed`。Bitbucket 若因 inactive reviewer 等拒绝 PUT，会在写失败里体现；本包不读取/处理 reviewer 活跃状态。

**`merge`**：

1. 校验 `method ∈ mergeMethods ∩ 配置`、`headSha` 为完整 commit、存在 token；
2. 预读 PR + 解析完整 head；已 merged 且 head 匹配返回 `undefined`（幂等）；已 merged 其他 head → `stale`；非 open → `failed`；head 不匹配 → `stale`；
3. 根据目标分支策略选具体 strategy，`POST` JSON（包含 `type` 与 `merge_strategy`；**不发送** `close_source_branch`，保留 PR 创建时的默认）；
4. 200 且响应 PR 为 `MERGED` → 成功；202 + `Location` → 轮询 `task_status`（PENDING 持续，SUCCESS→成功，错误→`unknown`，超 `maxMergePollMs`→`unknown`）；202 无 Location 或 200 未确认 → 回读对账；
5. 写失败 → 同样回读对账，区分 head 移动/已合并/真正失败。

**限制**：Bitbucket merge API 没有 expected-head 参数。预检与 POST 之间若有人 push，Bitbucket 仍可能合并新 head；回读能识别移动，但无法完全消除竞态（与 Gitee provider 同类）。merge queue 场景下 202/queued 可能超过 `maxMergePollMs`，这时返回 `unknown`，需用户在 Bitbucket 侧确认；真实队列未实测。

### 2.5 请求成本与限流

- 一个 open PR 的轮询快照，**新 head** 约 5 个请求：PR detail + `GET /commit/{short}` + statuses 第 1 页 + diffstat 第 1 页 + mergeability checks。
- **同一 head 后续轮询**：commit 解析和 diffstat 命中缓存，约 3 个请求（detail + statuses + mergeability）；merged/closed 跳过 mergeability，约 2 个。
- `diff` 额外 1 个请求；`fileText` 2 个（meta+raw）；`fetchChecks` 按 statuses 分页追加；`merge` 预读 + commit 解析 + POST（+ 对账/轮询）。
- `snapshotBatchSize`（默认 8）与 `maxConcurrentRequests`（默认 4）控制批量；`maxChecksPages`（10）、`maxDiffstatPages`（20）、`maxHeadResults`（20）、`maxCachedCommits`（256）为上限。
- Bitbucket 的配额随认证方式/端点不同；本包把 429 与限流文案映射为 `rate-limited`，不实现重试/退避（DSH 的轮询间隔与失败退避负责节流）。未在真实账号测过配额头。

---

## 3. 安装与配置

### 3.1 前提

- DSH **0.3.0-rc.3 或 0.3.0-rc.4**（`engines.dsh: >=0.3.0-rc.3 <0.4.0`），Node >= 24.9。
- profile 中启用 forge 注册表 `@deepseek-ai/dsh-experimental-forge`（`ctx.forge`）。
- Bitbucket Cloud 仓库 URL 默认 `bitbucket.org`；Bitbucket Data Center 不支持。

启用注册表的两种方式（**二选一**，不要同时插入同一个 `forge` id）：

1. **已启用官方 forge bundle**（含 `forge`、`forge-github`、`forge-gitlab`、`forge-session` 与 panel 的 `@deepseek-ai/dsh-experimental-forge-bundle`）：安装本包即可；本包的 `cordis.patch.yml` 只追加 `forge-bitbucket` 行。
2. **没有启用官方 forge bundle**：安装本包后额外叠加 `cordis.forge-registry.patch.yml`（只插入 `id: forge` 行）。一次性启动：
   ```bash
   dsh --profile <profile> --patch /abs/path/dsh-forge-bitbucket/cordis.forge-registry.patch.yml
   ```
   若同时启用了官方 forge bundle，请不要再加这个 overlay。

### 3.2 作为 DSH bundle 安装

**本地目录（当前可用）**

```bash
# 1) 安装本地 bundle（会 link 到该 profile；按 DSH 的插件安装命令）
dsh plugin --profile <profile> add /abs/path/dsh-forge-bitbucket

# 2) 如未启用官方 forge bundle，启动时叠加注册表 overlay
dsh --profile <profile> --patch /abs/path/dsh-forge-bitbucket/cordis.forge-registry.patch.yml

# 也可在 Plugins 页面选择 Add plugin 安装本地目录
```

**GitHub tarball（`PerryLink/dsh-forge-bitbucket` 仓库已存在；`v0.1.3` tag 由发布流程推送）**

可用 GitHub tarball 安装或作为依赖：

```bash
# 下载/解压后按本地目录安装
dsh plugin --profile <profile> add /abs/path/to/dsh-forge-bitbucket

# 或作为 Node 依赖安装该 tarball
npm install https://github.com/PerryLink/dsh-forge-bitbucket/archive/refs/heads/main.tar.gz
```

**npm（首发）**

**0.1.3 由 2026-12-18-rc4 发布流程首发到 npm**（首版采用 token bootstrap（有效 `NPM_TOKEN`）；后续版本走 OIDC Trusted Publishing：需在 npm 包设置配置 trusted publisher: repo=PerryLink/dsh-forge-bitbucket, workflow=release.yml, environment 空, permission=publish；本仓当前缺 `release.yml`，后续 OIDC 前需先补）。2026-12-19 发布前 `npm view dsh-forge-bitbucket` 返回 404；发布后按 DSH 插件安装流程安装 `dsh-forge-bitbucket`（本次发布前未验证安装命令对该包名的解析）。

`package.json` 的 `dsh.bundle.patch` 指向 `cordis.patch.yml`：

```yaml
- insert:
    - id: forge-bitbucket
      name: dsh-forge-bitbucket
      config:
        hosts:
          - bitbucket.org
```

**profile 配置示例（bearer，推荐）**

```yaml
- id: forge-bitbucket
  name: dsh-forge-bitbucket
  config:
    hosts: [bitbucket.org]
    tokenEnv: BITBUCKET_TOKEN        # OAuth access token / access token
    authMode: bearer
    timeoutMs: 15000
    snapshotBatchSize: 8
    maxConcurrentRequests: 4
```

**profile 配置示例（Atlassian API token + 邮箱，Basic）**

```yaml
- id: forge-bitbucket
  name: dsh-forge-bitbucket
  config:
    hosts: [bitbucket.org]
    authMode: basic
    tokenEnv: BITBUCKET_TOKEN        # Atlassian API token（需 scope，见 §3.5）
    emailEnv: BITBUCKET_EMAIL        # Atlassian 账号邮箱（不是 Bitbucket username）
```

> 修改配置后需要让 DSH 重新加载插件；本包没有 `.volatile()` 热更新。`hosts` 只影响 URL 归属，API 请求始终发往 `apiBaseUrl`（默认 `https://api.bitbucket.org/2.0`）。

### 3.3 作为库使用

```js
import { BitbucketProvider } from 'dsh-forge-bitbucket'
// 源码目录：import { BitbucketProvider } from './dsh-forge-bitbucket/src/index.js'

const provider = new BitbucketProvider({
  hosts: ['bitbucket.org'],
  tokenEnv: 'BITBUCKET_TOKEN',
  // token: '...',              // 更推荐环境变量，避免 --dump-config/配置快照暴露
  // authMode: 'bearer',        // 或 'basic'（同时提供 email/emailEnv）
  // emailEnv: 'BITBUCKET_EMAIL',
})

ctx.forge.register(provider)
```

作为 Cordis 插件：

```js
import * as ForgeBitbucket from 'dsh-forge-bitbucket'

await ctx.plugin(ForgeBitbucket, {
  hosts: ['bitbucket.org'],
  tokenEnv: 'BITBUCKET_TOKEN',
})
```

`src/index.js` 导出 `name = 'forge-bitbucket'`、`inject = ['forge']` 与 `apply(ctx, config)`；`apply` 内创建 `BitbucketProvider` 并注册到 `ctx.forge`，dispose 时由 Cordis effect 注销（集成测试验证）。

### 3.4 配置项

| 键 | 默认 | 说明 |
|---|---|---|
| `hosts` | `['bitbucket.org']` | 本 provider 认领的 host 列表（小写去重）；每项须为合法 `host[:port]`；不同 provider 不得共享 host。 |
| `token` | — | 直接配置令牌；非空时优先于环境变量。**会出现在 profile/`--dump-config` 中，推荐用 env。** |
| `tokenEnv` | `'BITBUCKET_TOKEN'` | 读取令牌的环境变量名。Bearer 模式下是 access token；Basic 模式下是 Atlassian API token。 |
| `authMode` | `'bearer'` | `'bearer'`：`Authorization: Bearer <token>`；`'basic'`：`Authorization: Basic base64(<email>:<token>)`（Atlassian 邮箱 + API token，不是 app password）。 |
| `email` | — | Basic 模式的 Atlassian 账号邮箱；直接配置时优先于环境变量。 |
| `emailEnv` | `'BITBUCKET_EMAIL'` | Basic 模式读取邮箱的环境变量名；`authMode: 'basic'` 时邮箱必填，否则构造报错。 |
| `apiBaseUrl` | —（`https://api.bitbucket.org/2.0`） | 覆盖 API 根地址；用于 mock/代理；须为 http(s) URL。响应中返回的链接必须仍在该 origin + 路径前缀下。 |
| `timeoutMs` | `15000` | 单次 HTTP 请求超时（≤ 2147483647）；读超时→`unavailable`，写超时→`unknown`。 |
| `maxOutputBytes` | `8388608` | 单次响应字节上限；超出→读 `too-large` / 写 `unknown`。 |
| `maxFileBytes` | `4194304` | `fileText` 文件大小上限；meta 先判断，raw 响应用它做字节上限。 |
| `snapshotBatchSize` | `8` | 每个 DSH 轮询 fetch 调用最多读取的 PR 数（注册表分批）。 |
| `maxConcurrentRequests` | `4` | 一次 `fetch` 内并发处理 PR 的上限。 |
| `maxChecksPages` | `10` | `fetchChecks` 最多翻页数（每页 100；轮询只读第 1 页）。 |
| `maxDiffstatPages` | `20` | diffstat 最多翻页数；超限→`too-large`。 |
| `maxHeadResults` | `20` | `findByHead` 最多返回条数（1–100）；另受最多 10 页限制。 |
| `maxReviewers` | `25` | 快照 reviewer 保留数；超出 `reviewersTruncated=true`。 |
| `maxCachedCommits` | `256` | 缩写 SHA→完整 SHA 与按 head 的 diffstat 摘要缓存条数（LRU 简化）。 |
| `maxMergePollMs` | `30000` | 202 合并任务轮询总时长上限；超时→`unknown`。 |
| `mergePollIntervalMs` | `500` | 合并任务轮询间隔（必须 ≤ `maxMergePollMs`）。 |
| `mergeMethods` | `['merge','squash','rebase']` | 允许的 DSH 合并方法；快照 `mergeMethods` 在目标分支未报策略时回退到它。 |

未知键被忽略。非法值在构造/`apply` 时抛 `forge-bitbucket: ...`（集成测试验证）。`readDescription` 返回空标签（Bitbucket PR 没有标签）。

### 3.5 令牌、scope 与安全性

**凭据读取顺序**：非空 `config.token` → `process.env[tokenEnv]`（默认 `BITBUCKET_TOKEN`）；Basic 模式邮箱：非空 `config.email` → `process.env[emailEnv]`（默认 `BITBUCKET_EMAIL`）。

**scope**（Atlassian API token，按端点文档；OAuth 对应为 `account` 等）：

- `GET /2.0/user`（readiness）：`read:user:bitbucket`；
- 仓库 / 源码 / diffstat：`read:repository:bitbucket`；
- PR detail/list/statuses/mergeability：`read:pullrequest:bitbucket`；
- draft PUT / merge：`write:pullrequest:bitbucket`。

具体 scope 名称以 Atlassian API 文档与你创建 token 时的页面为准。**API token 必须创建为带 scope 的 token**；无 scope 的 token 会被拒绝。OAuth access token 通常需要 `account`（readiness）+ repository + pullrequest（写需 write scope）。

**安全边界**：

- 令牌只保存在 provider 与 HTTP 客户端的**私有字段**；`JSON.stringify(provider)` 与公开属性不包含 token/email（测试断言）。token 只出现在 `Authorization` 头；**不放进 URL/查询参数**（与 Gitee 的 query 模式不同）。
- 诊断会移除 token、Basic 认证串与 `Authorization` 头值；Bitbucket 的 HTML 错误页被丢弃；诊断限长 500 字符。Bitbucket 错误体里的 required/granted scope 会附在消息中，便于定位权限问题。
- 测试的 mock 请求日志只记录 `auth` 模式（`bearer`/`basic`/`none`），不记录 Authorization 头；日志中仍含测试 token 的断言为 false。
- 不读取任何本地凭据文件、不修改真实 `~/.dsh`、不启动真实 DSH profile；测试仅访问 `127.0.0.1` 临时端口。
- API 响应中的 `next`、`links.diff`、`links.diffstat`、merge task `Location` 在跟随前校验 origin/path 必须仍在配置的 API 根之下，避免被恶意/异常响应引到别的主机（`src/http.js` 的 `resolveApiLink`）。
- `fileText` 拒绝空路径、绝对路径、`.`/`..` 段与 NUL；workspace/repo/number 与 commit 都做格式校验后再拼入 URL。
- 直接写在 `config.token`（或 `config.email`）里的值可能出现在 profile 文件、`--dump-config` 或日志中；**优先使用环境变量**。本包不会把 token 写入任何文件。

**`readiness` 的 scope 注意**：`/user` 需要账号类 scope。只给了仓库/PR scope 的 API token 可能在真实读/写都能用时，`/user` 返回 403；本包会报 `unauthenticated`（消息里含 Bitbucket 的 required/granted scope 提示）。此时请给 token 加 `read:user:bitbucket`（OAuth 加 `account`），或忽略该探活的 scope 限制（写明在本 README §5）。这是实际的已知限制；未使用真实 token 验证过该行为。

---

## 4. 测试

### 4.1 运行

零依赖，无需 `npm install`；本机 Node **v24.22.3**，DSH checkout 为 **0.3.0-rc.4**（`/home/yy/deepseek-harness`，`9e7a095561`；早前 rc.3 基线为 `d87fa15ef2`）：

```bash
cd /mnt/d/Projects/dsh/plugins/dsh-forge-bitbucket
npm test
```

结果（2026-12-18，DSH checkout `0.3.0-rc.4`）：

```text
ℹ tests 58
ℹ suites 7
ℹ pass 58
ℹ fail 0
```

按 strict 与 `includePrerelease: true` 两种 semver 规则实测 `engines.dsh: >=0.3.0-rc.3 <0.4.0` 均接受 `0.3.0-rc.4` / `0.3.0-rc.3`，拒绝 `0.4.0-0`。

单独跑：

```bash
node --test test/urls.test.mjs test/mapping.test.mjs
node --test test/provider.test.mjs test/actions.test.mjs
node --test test/plugin.test.mjs          # 需要本地 DSH checkout；DSH_ROOT 可覆盖
```

### 4.2 覆盖点

- URL：HTTPS/SSH/scp/git remote、host/端口规则、Bitbucket PR URL、`changeRequestUrl`/`fileUrl` 往返、安全路径编码、完整/缩写对象名、key 格式。
- 映射：state/draft、author login 优先级、reviewer 来源/排序/作者排除/bot/team/截断、reviewDecision 近似、merge 策略选择、commit statuses 状态与 rollup、diffstat 求和、描述无标签/无图片。
- 快照：open/draft/merged/closed、`fields` 扩展、缩写 head 解析为完整 SHA、diffstat 分页求和、mergeability、checks 截断与 `fetchChecks` 全量、PR 缺失/拒绝/未配置 host/无效 ref 的逐项隔离、commit/diffstat 缓存、mergeability 端点失败降级。
- 读：`diff`（固定链接、stale、555）、`fileText`（meta/raw、目录、缺失、大小、非法路径、非法 commit）、`findByHead`（默认分支、fork 排除、query、错误）、`readiness`（ready/无 token/401/未配置 host/5xx）、`readDescription`。
- 写：`markReady`（草稿/已就绪/非 open/无 token、PUT body/无重复写）、`merge`（成功、策略映射、head stale、冲突拒绝、500 后已合并对账、未知状态、202 异步 task 轮询、unsupported/disabled/branch-incompatible、幂等已合并、无 token、无效 head）。
- 鉴权与配置：Bearer、Basic（邮箱+API token）、自定义 env、配置校验、凭据不进入错误/请求日志、token 不进入 URL、abort（飞行中与预中止）、构造器配置错误。
- 真实 DSH 集成（8 项）：rc.3/rc.4 版本探测、Cordis 注册/describe/URL&key 对齐、`ctx.forge.watch`、已实现读/写委托、所有省略能力的 unsupported/failed、dispose 注销、配置校验、无 token 公共读与 unauthenticated readiness。

**mock 边界**：mock 服务器模拟真实响应形状（含缩写 SHA、fields 仅在请求时出现、分页 next、`links.diff`/`links.diffstat`、202 task、401/500/555、head race），但它是依据官方文档与匿名公共 API 观测构造的，**不是真实账号验证**。

**额外匿名真实只读冒烟（不进 `npm test`）**：2026-12-18 用 `BitbucketProvider`（无 token、默认 `api.bitbucket.org`）读取公共仓库 `atlassian/aws-code-deploy` 的 PR #55，得到 merged 快照（完整 head、1 条 `SUCCESSFUL` status、reviewers、diffstat 6/2）、可解析的统一 diff、`bitbucket-pipelines.yml` 文本和描述。它证明真实失败/成功响应能被本 provider 解析；**没有**覆盖私有仓库、写操作、draft、mergeability（已合并 PR 被有意跳过）或 merge queue。

### 4.3 未验证 / 不在测试范围

见 §5。

---

## 5. 限制与未验证清单

**未经真实账号/凭据验证**：

- 任何真实 Bitbucket 账号上的读写（`markReady`、`merge`、私有仓库、fork PR）；本轮没有任何真实 token。
- OAuth Bearer 与 Atlassian API token Basic 的实际服务端行为与 scope 需求（scope 来自文档与公开问题报告）。
- `PUT pullrequests/{id}` 清除 `draft` 的真实响应；依据是 Swagger 请求体 schema 和第三方文档，未在真实账号执行。
- `/user` readiness 与 API token scope 的实际行为；缺少 `read:user:bitbucket`/`account` 时可能误报 `unauthenticated`（§3.5）。
- `mergeability/checks` 对 open PR、带权限用户的实际返回（公共仓库已合并 PR 的匿名只读探测正常）；这是较新的端点，旧账号/代理可能没有。
- 202 merge queue / task-status 轮询（mock 覆盖）；真实合并队列中 `PENDING` 可能远超 `maxMergePollMs`，之后返回 `unknown`。
- DSH Web UI 的 forge panel 渲染、真实 profile 安装/启动；本会话只做了进程内真实 `ForgeService` 集成，未做隔离 `DSH_HOME` 的 `dsh plugin add`/`--dump-config` 冒烟。
- LFS 文件的 `src` 重定向行为、二进制文件文本解码（`fileText` 返回 UTF-8 文本，不保证任意二进制无损）。

**语义近似**：

- `reviewDecision` 是根据 reviewers/participants 的近似，不是 Bitbucket 的权威结论；不参与 `mergeReady`。
- `mergeMethods` 中的 `rebase` 可能对应 Bitbucket 的 `fast_forward`（仅当目标分支只接受 fast-forward 时）；文档已标注。Bitbucket 支持的策略比 DSH 三种更细（`squash_fast_forward`、`rebase_merge` 等），本包优先选择语义最近的策略。
- `mergeReady` 依赖 mergeability checks 端点；端点失败/缺失时 `mergeability=unknown`、`mergeReady=false`，可能低估可合并性。
- `closedAt` 在 `closed_on` 缺失时回退 `updated_on`；`additions/deletions` 仅来自 diffstat（不读 diff 自行计数）。
- review 的 `verdict` 只有 approved/changes-requested/null（Bitbucket participant 无 commented/dismissed）；`reviewedSha` 恒 null；没有 codeOwner 数据。
- `unresolvedThreads=0`、`threadsTruncated=false`、`closingIssues=[]` 是“未读取”，不是“确认没有”。
- `checks` 只含 commit statuses，不含 Reports API 的 SECURITY/COVERAGE/TEST/BUG 报告；未知 state 视为 pending；`STOPPED→cancelled`，rollup 计为 failure。
- `checksTruncated` 在轮询时只读第一页，超过 100 即 true；`fetchChecks` 最多 `maxChecksPages` 页。`startedAt=created_on`、`completedAt=updated_on(terminal)` 是近似。
- 省略 `baseSha`；`headSha` 需要一次 commit 解析（每新 head 一次，缓存）。`diff` 的 `base` 参数被接受但不使用（PR diff 链接已钉住 base）。
- 没有 expected-head 的原子合并；竞态窗口见 §2.4。
- fork PR：`findByHead` 按要求排除 fork；`fileText` 只读目标仓库（PR 的 repository），**fork 的 head commit 可能不在目标仓库**，因此对 fork PR 的 `fileText` 可能 `not-found`；未实现回源 fork 仓库的回退（README 明确限制）。
- `markReady`/`merge` 不回读校验 reviewer 活跃状态；Bitbucket 因 inactive reviewer 拒绝更新时会以失败消息体现，不自动重试。
- Bitbucket Data Center（Server）不支持；仅 Bitbucket Cloud。`hosts` 的额外主机只是 URL 归属，API 仍为全局 `api.bitbucket.org`（除非 `apiBaseUrl`）。
- 未实现的可选能力见 §2.2（`readActivity`、comments、reviews、state changes、auto merge、commits/compare/mergeBase、viewed marks、checks rerun、review requests、branch update、viewer lists、briefs）。
- 未实现重试/退避；429 由 DSH 轮询节奏处理。未精确测配额。
- 0.1.3 由 2026-12-18-rc4 发布流程首发到 npm（首版 token bootstrap；后续 OIDC Trusted Publishing 需配置 trusted publisher: repo=PerryLink/dsh-forge-bitbucket, workflow=release.yml, environment 空, permission=publish；本仓当前缺 `release.yml`）；未写发布证据文件；§1 的 API 事实来自官方 Swagger/文档与匿名只读探测，不是真实账号集成证据。

---

## 6. 复跑与文件索引

```bash
cd /mnt/d/Projects/dsh/plugins/dsh-forge-bitbucket
npm test                                    # 58 tests
DSH_ROOT=/path/to/deepseek-harness npm test # 指定其他 checkout
```

- 实现入口：`src/index.js`；provider：`src/provider.js`；HTTP：`src/http.js`；映射：`src/mapping.js`。
- 测试入口：`test/*.test.mjs`；mock：`test/mock-bitbucket.mjs`；fixtures：`test/fixtures.mjs`。
- git 历史见 `git log`；发布由主代理 2026-12-18-rc4 流程执行（推 main/tag + npm 首发，后续 OIDC），本开发子代理不 push/tag/publish。

---

## 7. 参考来源

**DSH 契约与参考**

- DSH checkout：`/home/yy/deepseek-harness/packages/experimental/forge/src/types.ts`（2026-12-18 复核时 0.3.0-rc.4 `9e7a095561`；最初研究基线 0.3.0-rc.3 `d87fa15ef2`）；`packages/experimental/forge-github`、`forge-gitlab`（实现参考）。
- npm tarball：`@deepseek-ai/dsh-experimental-forge@0.3.0-rc.4`（`package/src/types.ts`；与 rc.3 diff 为空）。
- 同工作区参考：`/mnt/d/Projects/dsh/_work/dsh-forge-gitee`（只读）。

**Bitbucket Cloud**

- [Bitbucket Cloud REST API 2.0 Swagger](https://api.bitbucket.org/swagger.json)（2026-12-18 获取）
- [Pull requests](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-pullrequests/)
- [Commits（diff / diffstat / statuses）](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-commits/)
- [Source（src / meta）](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-source/)
- [Users（`/user` 与 scope）](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-users/)
- [Reports](https://developer.atlassian.com/cloud/bitbucket/rest/api-group-reports/)
- [Authentication intro](https://developer.atlassian.com/cloud/bitbucket/rest/intro/#authentication)
- [Atlassian Support — API tokens](https://support.atlassian.com/bitbucket-cloud/docs/api-tokens/)
- [Atlassian Support — 401 / app password 与 API token](https://support.atlassian.com/bitbucket-cloud/kb/getting-401-http-error-while-authenticating-to-bitbucket-cloud-rest-apis/)
- 匿名只读探测：`https://api.bitbucket.org/2.0/repositories/atlassian/aws-code-deploy` 与 PR #55、其 commit/statuses/diff/diffstat/src/mergeability checks（2026-12-18）
- 第三方（draft/API token 说明，仅作交叉核对）：[Bitbucket draft pull requests](https://lesstep.com/bitbucket-pull-requests/draft-pull-requests/)、[API token vs access token](https://lesstep.com/bitbucket-pull-requests/api-token-vs-access-token/)

**市场抽样**

- npm：[`dsh-forge-bitbucket`（2026-12-19 发布前 404）](https://registry.npmjs.org/dsh-forge-bitbucket)、[`dsh-git-credentials`](https://www.npmjs.com/package/dsh-git-credentials)、[`@dsh-git/bitbucket`](https://www.npmjs.com/package/@dsh-git/bitbucket)、[`@dungsil/dsh-plugin-forge-gitea`](https://www.npmjs.com/package/@dungsil/dsh-plugin-forge-gitea)、[`dsh-forge-gitcode`](https://www.npmjs.com/package/dsh-forge-gitcode)、[`dsh-forge-gitlab`](https://www.npmjs.com/package/dsh-forge-gitlab)、[`@deepseek-ai/dsh-experimental-forge`](https://www.npmjs.com/package/@deepseek-ai/dsh-experimental-forge)
- GitHub：[OMSociety/dsh-git-forge](https://github.com/OMSociety/dsh-git-forge)（★9，2026-12-18）、[maxmilian/dsh-forge](https://github.com/maxmilian/dsh-forge)（★4）、[dungsil/dsh-plugins](https://github.com/dungsil/dsh-plugins)、[futuretea/dsh-forge-gitlab](https://github.com/futuretea/dsh-forge-gitlab)

> 文中星标/版本为 2026-12-18 抽样时点值；会随时间变化。市场结论是“抽样未见现成 Bitbucket ForgeProvider”，不是全量不存在证明。
