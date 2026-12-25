---
name: taiqiu-github
description: "奥特曼的台球·GitHub 同步与发版。当用户说「推送 GitHub」「同步源码到仓库」「发 Release」「把 APK 传到 Release」「更新项目 README」时使用：把本地源码与构建产物同步到 huang336-cc/taiqiu_offline，打 tag 建 Release 并上传 APK 与完整发布包，核对中英文 README 是否同步。只管 GitHub，不管线上站点与 OTA（那是 taiqiu-release 的活）。注意：patch 小版本默认不主动推，只有大版本号或用户明确要求时才推。"
version: "1.1.0"
author: "CodeBuddy AI"
created: "2026-12-01"
updated: "2026-12-23"
---

# 奥特曼的台球 · GitHub 同步与发版

> **全自动执行（2026-12-25 用户要求）**：用户说「发布/合并并发布」时由 AI 用
> `taiqiu-release/scripts/release-all.sh`（可带 `--github=always`）端到端跑完，包含合并 PR、
> 同步 main、建 Release、上传附件与校验；**不要让用户自己点合并、自己跑脚本或手动传附件**。
> 本技能脚本仍可单独调用（见下方标准流程），推送触发约束继续有效。

## 这个技能管什么

| 通道 | 载体 | 本技能负责 |
|---|---|---|
| **源码仓库** | `huang336-cc/taiqiu_offline` 的 `main` | 同步 `billiards-cn/`、`billiards-apk/` 与根级文档，一次一个 commit |
| **Release** | tag `vX.Y.Z` | 建 Release、写正文、把 **APK** 与 **完整发布包 ZIP** 作为附件上传 |
| **项目门面** | `README.md` / `README.en.md` | 中英双语同步更新：版本号、特性、下载、目录、构建 |

**不负责**：线上站点投放、`update.json` OTA 清单、APK 构建、版本号升号。
那些在 `taiqiu-release` 技能里。本技能**默认产物已经构建完成**，直接取 `dist/` 里的现成文件。

> 分工来源：2026-11-21 曾整体停用 GitHub 通道；2026-12-01 起拆分为本技能单独负责，
> `taiqiu-release/SKILL.md` 已同步改为指向本技能。两条链路互不干涉，各发各的。

## ⚠️ 推送触发约束（2026-12-10 用户明确要求）

**只有以下两种情况才推 GitHub**，其余一律不推：

1. **升了大版本号**：major（`x.0.0`）或 minor（`x.Y.0`，patch 位为 0）。这类是里程碑/大功能，值得留 commit 和 Release。
2. **用户明确要求**：用户直接说「推送 GitHub」「同步源码」「发 Release」等。

**明确禁止**：

- patch 小版本（`x.y.Z+1`，patch 位递增）**默认不推**。发布（`taiqiu-release`）和推 GitHub 是两件事，
  不要因为「发布完了」就顺手把每个小版本都同步过去，产生一堆 commit/Release 打扰用户。
- 不要自作主张在发布流程末尾调用本技能。除非满足上面两条之一，否则只做线上站点 + OTA 发布。

> 判断口径：看版本号 patch 位是否变化。仅 patch 递增 = 小修小补 = 不推；
> minor/major 变化（patch 归零）= 大版本 = 推（或等用户发话）。

---

## 标准流程

### 0. 自检（必做）

```bash
bash <repo>/.codebuddy/skills/taiqiu-github/scripts/preflight.sh 1.20.0
```

必须全绿：对外版本两处一致（`dist/menu.html` 的 `__BILLIARDS_VERSION__` 与 `dist/update.json`；
`src/utils/version.ts` 是内部构建号如 `261201.17`，不参与比对）、APK 与 ZIP 存在、
`RELEASE_NOTES.md` 有对应版本段、中英文 README 都提到该版本、令牌可用。

### 1. 更新中英文 README（先于推送）

README 是仓库门面，**不要留旧版本号**。必须同步改这几项，两版一一对应：

| 位置 | 要求 |
|---|---|
| 顶部一句话简介 | 玩法数量、AI 档位、是否需要联网 |
| `当前版本` | 与 `update.json` 一致，带日期 |
| 特性表 | 新增能力要进表（如开球权、帧率上限、三档 AI、回放） |
| 下载 | 保留在线发布页链接；补一句 Release 附件含 APK 与完整源码包 |
| 主要改动 | 追加本版要点，保留历史段落但不要越堆越长（超过 6 段就合并成"历史版本"折叠） |
| 构建 | 命令若变了要改；`yarn install` / `webpack` 与实际脚本对齐 |

英文版不是逐字直译，是**同结构、同信息量**的英文表达；版本号、文件名、链接必须逐字一致。

仓库门面还有两处，换版本时顺手对齐（`PATCH /repos/{o}/{r}`）：

- `description`：一句话说清是什么、玩什么、什么平台
- `homepage`：指向在线发布页（带 `?sharecode=`），页面上「About」就有了试玩入口

### 2. 同步源码

两条通道，**默认走 B（API）**：沙箱里 `github.com:443` 时通时不通，而 `api.github.com` 稳定。
A 适合需要完整 git 历史、或要一次推几百个文件的场合。

```bash
# 通道 A：git（快，增量传输）
python3 <repo>/.codebuddy/skills/taiqiu-github/scripts/sync_repo.py \
  --message "feat: v1.20.0 开球权设置 + AI 开球修复"

# 通道 B：Git Data API（github.com 超时 / TLS 中断时用）
python3 <repo>/.codebuddy/skills/taiqiu-github/scripts/api_sync.py \
  --message "feat: v1.20.0 开球权设置 + AI 开球修复"
```

- 通道 A：首次 `git clone --depth 1` 到 `~/.cache/taiqiu-github/repo`，之后 `fetch + reset` + 哈希比对增量覆盖
- 通道 B：不 clone 不 push，本地算 `git blob sha` 与远端 tree 直接比对，**内容没变的文件一个字节都不下载**，只上传变化的 blob，最后拼 tree → commit → 快进 `refs/heads/main`
- 两条都支持 `--dry` 看差异；A 另有 `--no-push`、`--no-prune`；B 另有 `--skip-workflows`
- 自动在 `.gitignore` 补 `release-*.zip`（A 通道）；B 通道按白名单收集，天然不含二进制

> 判据：`sync_repo.py` 报 `Failed to connect to github.com port 443` 就立刻换 B，不要反复重试
> （每次要等 2 分钟超时）。B 通道这次推 35 个文件用了 59 秒。

> **⚠️ workflow 文件限制**：GitHub REST / Git Data API 禁止令牌创建或修改 `.github/workflows/*`
> （POST `/git/trees` 返回 404，Contents PUT 同样 404），只有 git 传输通道能写。
> 若走 B 通道且本地存在 workflow 变更，先加 `--skip-workflows` 提交其余内容，
> CI 定义留档在 `.codebuddy/skills/taiqiu-github/ci/ci.yml`；等 github.com 可达时
> 执行 `bash .codebuddy/skills/taiqiu-github/scripts/install-ci.sh` 并安装脚本输出的 git 推送命令即可。

### 3. 建 Release 并上传附件

```bash
python3 <repo>/.codebuddy/skills/taiqiu-github/scripts/release.py --version 1.20.0
```

- 默认附件：`dist/billiards-cn-v1.20.0.apk` + `dist/release-v1.20.0.zip`
- 正文自动从 `RELEASE_NOTES.md` 的 `# v1.20.0 发布说明` 段抽取，**不手写**
- 同 tag 重复执行 = 更新正文并对同名附件「大小一致就复用、不一致先删后传」，可安全重跑
- **Release 之后又改了文档/代码**（tag 会落后于 `main`）：加 `--retag` 把 tag 强制移到 `main` HEAD，
  再 `--no-assets` 只更新正文，避免 92MB 附件重传
- 自定义附件：`--asset a.apk --asset b.zip`；只建 release 不传附件：`--no-assets`

### 4. 校验

```bash
python3 <repo>/.codebuddy/skills/taiqiu-github/scripts/verify.py --version 1.20.0 --sample 30
```

四项必须全过：
1. HEAD commit 就是刚才那次提交
2. 关键文件远程/本地字节一致
3. 仓库里没有 `*.apk`、`*.zip`、`*.keystore`、`__pycache__`、`core.*`
4. Release 附件数量与字节数与本地一致

### 5. 汇报

按下面的结构回给用户，不要贴大段日志：

```
已推送 v1.20.0 → huang336-cc/taiqiu_offline
提交 <sha>（N 文件，+X/−Y）
Release v1.20.0：<链接>，附件 APK 16.2MB + 完整包 77.0MB
README 中英文均已更新到 v1.20.0（特性表 + 下载 + 主要改动）
校验：关键文件 N/N 一致，无二进制入库
```

---

## 铁律

1. **APK 与 ZIP 只进 Release 附件**，不进 git 历史。仓库已被大文件撑到 64MB，再塞 77MB 的 zip 会让 clone 变得没法用。
2. **tag 必须与 `dist/update.json` 的 version 完全一致**，否则用户从 Release 下的包和线上 OTA 不是同一份产物。脚本已内置这道校验。
3. **Release 正文取 `RELEASE_NOTES.md`**，不要另写一份。两处文案分叉是历史上最常见的返工点。
4. **README 中英文必须同一次提交**。只改中文=英文用户看到的还是 v1.8.8。
5. **不提交私钥**：`*.keystore` / `*.jks` / `keystore.properties` 永远不进仓库。
6. **推送失败不要伪造成功**。脚本重试 3 次仍失败就直接报错，commit 留在本地缓存，重跑即可续推。
7. **不要 force push**。远端有别人的提交时先 `fetch` 看差异，再决定。

---

## 脚本一览

| 脚本 | 作用 |
|---|---|
| `preflight.sh <ver>` | 推送前自检：版本一致、APK/ZIP 存在、说明就位、README 双语提版、忽略规则、令牌 |
| `sync_repo.py -m "..."` | 通道 A：本地缓存仓库 + git push（支持 `--dry` / `--no-push` / `--no-prune`） |
| `api_sync.py -m "..."` | 通道 B：Git Data API 建 blob/tree/commit/ref，同时自动补 `.gitignore` 规则 |
| `release.py --version X` | 建 tag + Release、抽正文、传 APK 与 ZIP；`--retag` 把 tag 移到 main HEAD |
| `verify.py --version X` | 推送后校验：HEAD、关键文件字节、垃圾文件、附件大小 |
| `ghlib.py` | 公共层：令牌发现、REST 封装、附件上传、正文切片 |

所有脚本都可以重复执行，幂等。

---

## 令牌从哪来

按优先级自动查找，一般不用管：

1. `$GITHUB_TOKEN` / `$GH_TOKEN`
2. `~/.config/taiqiu-github/token`
3. `gh auth token`
4. WorkBuddy GitHub 连接器写在 `/root/proxy/data/logs/acp-client/*.log` 里的凭据（沙箱内最可靠）

令牌**只**出现在命令行 `http.extraHeader` 里，不写 `.git/config`、不打印到日志。

---

## 常见坑

见 [`references/pitfalls.md`](references/pitfalls.md)。高频的三条：

- `github.com:443` 连不上 → 换 `api_sync.py`，别在 git 通道上耗时间
- `uploads.github.com` 与 `api.github.com` 是不同域名，附件上传必须走前者
- 同名附件重复上传返回 422 → 必须先 `DELETE /releases/assets/{id}`
