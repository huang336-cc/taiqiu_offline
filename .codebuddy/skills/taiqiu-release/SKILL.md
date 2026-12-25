---
name: taiqiu-release
description: "奥特曼的台球·一键发布。当用户说「发布」「发版」「上线」「推一版」「出个新版本」「release」时使用：一次动作同时完成 ① 重新生成 OTA 清单，让已装的 App 启动时静默差量自更新 ② 把新产物投放到在线站点 https://a7b9dc0cd0da80587.app.workbuddy.host/?sharecode=I67DJCFW6E。含版本号升号、前端构建、APK 构建、发布包打包、线上直链实测、OTA 清单全量一致性门禁与旧包下架校验。不含 GitHub：本技能不推送 GitHub Release、不提交源码树（patch 小版本默认不推，只有大版本号或用户明确要求才推）。"
version: "1.3.0"
author: "CodeBuddy AI"
created: "2026-11-20"
updated: "2026-12-23"
---

# 奥特曼的台球 · 一键发布

## 这是什么

用户说「发布」时，**不是只发一个 APK**。这个项目有两条分发通道，必须同时更新：

| 通道 | 载体 | 更新方式 | 用户怎么拿到 |
|---|---|---|---|
| **在线站点** | `<repo>/billiards-cn/dist/` | 文件落到 dist 即生效（网关闭环，无需重启） | 打开分享链接直接玩 |
| **OTA 自动更新** | `dist/update.json` | 已装 App 启动时拉清单，按 SHA-1 差量下载，下次启动生效 | 什么都不用做 |

**dist 是唯一真相源**：两条通道都从 `dist/` 取产物。不要另建目录、不要手改线上文件。

> **GitHub 通道已拆分为独立技能 `taiqiu-github`（2026-12-01）。**
> 2026-11-21 曾整体停用 GitHub；现在源码同步、tag/Release、APK 与完整包附件、README 双语
> 都由 `taiqiu-github` 负责。本技能只做「线上站点 + OTA 清单 + APK/ZIP 构建与投放」，
> 不要在 `publish.sh` 里加 GitHub 步骤，也不要再调用这里的 `sync-source.js` / `make-release.js`（历史留档）。
> 用户说「推送 GitHub」「发 Release」「更新 README」时，走 `taiqiu-github`。
>
> **⚠️ 推送触发约束（2026-12-10 用户要求）**：只有 ① 升了大版本号（major/minor，patch 位归零）
> 或 ② 用户明确说「推送 GitHub」时才推。**patch 小版本默认不推**——发布完不要顺手同步 GitHub，
> 否则每个小版本都产生 commit/Release，打扰用户。此约束详见 `taiqiu-github/SKILL.md` 顶部。

## ⚡ 全自动一键发布（2026-12-25 用户要求：AI 自行跑完，禁止让用户手动）

用户说「发布」「合并并发布」「推一版」「不想手动执行」时，**AI 直接端到端跑完**：
合并 PR → 升号构建 → OTA/APK/ZIP 投放 → 文档更新 →（按规则）GitHub main/Release → 校验。
**禁止**把「你去点 Merge」「你自己跑一下脚本」「以后两步」留给用户操作；也不要在结束时只给手动步骤。

一键入口（自动完成全链路，推荐每次发布直接执行）：

```bash
bash <repo>/.codebuddy/skills/taiqiu-release/scripts/release-all.sh \
  --version=2.7.1 --body=/tmp/body.txt [--merge-pr=2] [--github=auto|always|never] [--message="..."]
```

- `--merge-pr=N`：先校验 PR 可合并 + CI 全绿再 squash 合并（冲突/红灯直接中止，不发布）；不传则跳过合并。
- `--version` 可省略，用 `--bump=patch|minor|major` 自动算新版本；AI 仍按下方规则评估改动量选版本。
- `--github`：`auto`（默认，仅 minor/major 推送，遵守推送触发约束）/ `always`（用户要求推 GitHub、或本次改动含需同步的技能脚本）/ `never`。
- 脚本自动：publish.sh 全链 → 追加 `RELEASE_NOTES.md` 本版段 → 更新中英文 README 版本与日期 → 重打 ZIP 并重验线上与清单 → api_sync main → release.py 上传 APK+ZIP → verify.py → 等 main CI 并汇报。
- 只改线上/OTA、不推 GitHub 时用 `--github=never`；需要查看计划可加 `--dry`。

## 触发后的默认动作

1. 用户说「发布」但没说版本号 → **先评估本次变更量，再自行决定升号级别**，并说明"这次按 x.y.z 发布"：
   - **小改**（文案、样式微调、单个 bug 修复）→ **patch +1**（`x.y.z+1`）。
   - **变更量大**（多个模块联动、新功能上线、交互/布局重构、协议或数据流改动、一次修掉一串问题）→ **自行迭代大版本号**，不要继续堆 patch：升 **minor**（`x.y+1.0`）；若是里程碑式重构或破坏性变更，升 **major**（`x+1.0.0`）。
   - 判断口径：改动涉及 ≥2 个功能点、或触及核心链路（网络/存档/物理/结算/界面结构）、或 patch 已在同一 minor 下累积到两位数时，按"变更量大"处理。宁可升大，不要为了省事一直 patch。
2. 用户没说改了什么 → 看文件改动判断，或直接问一句本次变更要点（发布文案必需）。
3. 用户说的「发布」若发生在功能改动后 → 先确认该改动已实测通过；**没验过就先验，不要直接发**。
4. 用户只要求"更新在线链接不动 App" → 仍然要走升号 + 构建，否则 `index.js` 缓存对不上，会看到新旧混杂。

## 铁律（违反任何一条都算发布失败）

1. **版本号必须升**，三处载体同步：`dist/menu.html` 的 `__BILLIARDS_VERSION__`、`package.json`、发布页/履历文案；内部构建戳由 webpack 编译期注入 `__BUILD_VERSION__` 并写出 `dist/version.json`（`src/utils/version.ts` 不再被构建改写）。只改一处会导致 APK 版本不迭代或三处对不上。**升号级别按"触发后的默认动作"第 1 条按变更量自行决定：变更量大就迭代大版本号（minor/major），不要无脑 patch +1。**
2. **顺序不可乱**：文案定稿 → 升号 → 构建前端 → 生成清单 → 构建 APK → 打 ZIP → 投放 dist → **同步发布页下载链接并刷新清单** → 线上实测。清单若早于构建，APK 里内置的基线就是旧文件，新装用户会被迫重下全量。
3. **必须实测线上直链**，不接受"本地看起来没问题"。至少校验：首页 200、**首页下载链接指向当前版本**、menu 版本号正确、`update.json` 版本与文件数正确、APK 字节数与本地一致、**上一版 APK 已 404**。
3b. **发布后必跑清单全量一致性检查**（`python3 $SKILL/scripts/check-manifest.py <VER>`）：逐条核对「清单条目 ↔ 本地/线上文件」的 size、sha1、可达性，抓幽灵条目与脱节。**`verify-live.sh` 只抽样 3 个文件，抓不到「清单多一条记录」这类事故**——v1.23.40 的 `_scoretest.html` 幽灵条目就是因此漏检，导致用户端反复 HTTP 404。`publish.sh` 已在步骤 8.5 设为门禁；手动重发/只刷清单时必须手动跑。完整清单见 `references/post-publish-checklist.md`。
4. **发布页下载链接版本号必须随版本同步**：`index.html` / `menu.html` 只在 dist 手工维护，webpack 不会重建它们。下架旧包后若不同步链接，页面仍指向已删除的旧 APK/ZIP → **下载 404**。一键脚本已接入 `sync-download-links.js` 自动处理；同步改动了页面文件后必须**重新生成一次 OTA 清单**（`make-ota.js`），否则线上文件哈希与 `update.json` 不一致。
5. **APK 与 ZIP 必须同名投放**：`billiards-cn-vX.Y.Z.apk`、`release-vX.Y.Z.zip`，放 `dist/` 根目录（在线发布页有下载入口，引用的就是这两个文件名）。
6. **旧产物下架**：投放新的同时 `rm` 掉上一版 apk/zip，否则链接能下到旧包，用户装完发现没更新。
7. **更新必须先问用户**：客户端发现新版本只允许弹窗询问（立即更新 / 以后再说 / 跳过此版本），**不允许任何体积阈值下的静默下载**。对局中（play.html）不弹模态框，挂起到主菜单再问。改动这条链路后，务必确认 `doApply()` 只有一个调用点（用户点「立即更新」）。
8. **壳（Java）改动要带 `minShell`**：改了 APK 内 Java 逻辑时，发布需 `MIN_SHELL=<新版本> bash publish.sh ...`，让旧壳被明确引导去装新包——否则旧壳会继续自动下载内容，界面文案说「会先询问」而实际不问，行为与承诺不一致。`make-ota.js` 会把 `minShell` 沿用到后续版本，不会因为下次忘记传参而失效。
   v1.23.2 起，壳升级不再跳浏览器：`make-ota.js` 会把 `dist/billiards-cn-v<version>.apk` 的
   name/size/sha1 写进 `update.json` 的 `apk` 字段，客户端（`ApkInstaller`）应用内下载并直接
   调起系统安装器；安装成功后删除 APK，中断则保留供设置页「立即安装」重试。
   **注意**：从更老的壳升到 v1.23.2 这一版，旧壳仍走一次浏览器下载页（旧代码里没有应用内安装），
   装到 v1.23.2 之后，后续壳升级才走应用内安装。
9. **发布文案写法不设限**：`add-changelog.js` 会规范化（剥掉 h1/h2、裸 `<li>` 自动包 `<ul class="about-text dim">`、段落包 `<p>`）。但**不要**在 body 里再写一遍版本标题，那会被当成正文。
10. **发布包必须过内容门禁**：`release-vX.Y.Z.zip` 净包约 38MB / 861 文件，上限 60MB。`make-zip.sh` 末尾与 `publish.sh` 步骤 6 后都会跑 `verify-release-zip.py`，检查「不缺必需文件 + 无垃圾（idsig/_backup/core dump/历史 apk）+ 体积」三项，任一失败即禁止发布。**禁止手工 `zip -r` 目录代替 make-zip.sh**（v2.0.18 就是 rsync 缺失走 `cp -a` 兜底分支把包撑到 93MB）。改动打包排除规则后须确认必需项不被误删——门禁的必需清单是唯一防线，新增 dist/构建脚本产物时同步更新 `required_patterns()`。详见 `PUBLISH_RULES.md` 第四节。
11. **构建后必须过真实浏览器启动冒烟门禁**（v2.5.0 渲染事故后新增）：`publish.sh` 步骤 3.6 调 `<repo>/billiards-cn/tools/publish/smoke-boot.js`，用真实 Chrome（SwiftShader）打开刚构建的 `play.html`，断言无 `[boot] 初始化失败`、无 pageerror/console error、`__bc.container.view.renderer` 与球数据就绪、canvas 尺寸 > 0、画面非纯色。`tsc`/`lint`/`jest`/`harness` 全绿也拦不住入口执行顺序错误（如 TDZ `ReferenceError`），**绝不可用静态检查替代这道门禁**。手动发布时执行：`node <repo>/billiards-cn/tools/publish/smoke-boot.js --dist=<repo>/billiards-cn/dist`。

## 路径约定（任意 agent / 任意 clone 位置通用）

本技能与 `changelog-builder`、`taiqiu-github` 一起随仓库自包含存放在 `<repo>/.codebuddy/skills/` 下。所有脚本自动从自身位置推导仓库根，兼容两种源码布局：① clone 后 `billiards-cn/` 与 `billiards-apk/` 在仓库根；② 沙箱内源码在 `dev/source/`。通常**不需要改任何路径**，可用环境变量覆盖：

| 变量 | 用途 | 默认值 |
|---|---|---|
| `WEB_DIR` / `APK_DIR_OVERRIDE` | 前端 / APK 源码目录 | 自动探测 `<repo>/billiards-cn`、` <repo>/billiards-apk` |
| `ANDROID_SDK` | Android SDK 路径 | `<repo>/dev/sdk`（缺少时须显式指定） |
| `HOST` / `SHARECODE` | 投放目标站点与分享码 | 本项目线上站点 |

入口：`bash <repo>/.codebuddy/skills/taiqiu-release/scripts/publish.sh --body=<要点文件>`。
前置依赖：Node 22 + `npm i`、JDK + Android SDK 34、Chrome/Chromium（启动冒烟门禁）、`puppeteer-core`、curl/python3；推 GitHub 另需 GitHub token（环境变量 `GITHUB_TOKEN` 或 `gh auth login`）。

## 标准流程

> **优先用一键脚本**，它把下面各步按正确顺序串起来（含自检、下架旧包、线上实测）：
>
> ```bash
> bash $SKILL/scripts/publish.sh --version=1.15.1 --body=/tmp/body.html
> ```
>
> `--body` 是发布文案（HTML 片段），不传则发布页与履历不出现本版说明。
> 分步说明保留给「只想重跑某一步」或排障的场景。

> 所有命令都在 `<repo>/billiards-cn` 下执行，除非注明。
> `SKILL=<repo>/.codebuddy/skills/taiqiu-release`

### 步骤 0 · 环境自检

```bash
bash $SKILL/scripts/preflight.sh
```

必须全部 ✓。它会检查 node/webpack、Android SDK（`$ANDROID_SDK`）、JDK、版本号载体、线上网关可达性、磁盘余量。

### 步骤 1 · 定稿文案（三处）

- 游戏内履历：`dist/menu.html` 内联 `<script id="ingameChangelog">`（`window.__CHANGELOG_HTML`，随 OTA/APK 更新）；`dist/changelog-data.js` 仅用于在线发布页，不进 OTA/APK
- 发布页卡片：`dist/index.html`（`<h2>vX.Y.Z 更新要点</h2>` 卡片）
- 发版说明：`<repo>/RELEASE_NOTES.md`（顶部新增一节）

前两处**必须**用 changelog-builder 的脚本生成。正文**每行一条要点，写成「高亮小结：说明」**（脚本会自动把冒号前包成 `<b>高亮小结</b>：`，小结 1~30 字；缺冒号/缺小结会直接报错退出）：

```bash
CB=<repo>/.codebuddy/skills/changelog-builder
node $CB/scripts/add-changelog.js --version=1.15.1 --body=/tmp/body.txt
```

> **强约束（勿违反）**：履历格式唯一入口是 changelog-builder。`taiqiu-release/scripts/add-changelog.js` 已废弃为转发器，直接调它也会转到上面这个脚本；**绝不手改** `changelog-data.js` / `index.html` 履历段。每条要点必须是 `<b>高亮小结</b>：说明`（裸 `<p>`、无 `<b>` 高亮前缀或缺冒号都不允许），用户已多次投诉「变更履历格式乱」。
>
> **构建前端之后、发布之前必跑硬门禁**（退出码非 0 禁止发布）：
> ```bash
> node $CB/scripts/verify-changelog.js --dist=$DIST --since=1.14.0
> ```
> 一键脚本 `publish.sh` 已在步骤 3.5 内置此门禁；若手动分步发布，须自行补跑。

> `RELEASE_NOTES.md` 会被打进 release ZIP，**必须在打 ZIP 之前写完**。

### 步骤 2 · 升版本号

```bash
bash $SKILL/scripts/bump-version.sh            # 自动 patch+1
bash $SKILL/scripts/bump-version.sh 1.16.0     # 或指定
```

脚本会算出显示构建戳（`YYMMDD.NN`，同日递增）并改写 `dist/menu.html` 与 `package.json`，同时刷新 `dist/*.html` 缓存参数；内部构建戳由 webpack 在编译时注入，落到 `dist/version.json`。
`AndroidManifest.xml` 不用动 —— `build-apk.sh` 从 `__BILLIARDS_VERSION__` 反推 versionName/versionCode。

### 步骤 3 · 构建前端

```bash
cd <repo>/billiards-cn
npm run build 2>&1 | tail -20
cat dist/version.json   # 确认编译期构建戳已写出
```

### 步骤 4 · 生成 OTA 清单

```bash
cp dist/update.json /tmp/update-prev.json      # 上一版，用于算增删
node tools/publish/make-ota.js --prev=/tmp/update-prev.json | tail -12
```

产出 `dist/update.json`（服务端清单，必须上线）与 `dist/ota-base.json`（随 APK 打包的基线）。
看到「增量 N 个文件 / X KB」即为正常；若增量接近全量，先查是不是误删/改名了大批文件。

### 步骤 5 · 构建 APK

```bash
cd <repo>/billiards-apk
ANDROID_SDK=$ANDROID_SDK ./build-apk.sh 2>&1 | tail -25
```

脚本自动：复制 dist → 重新生成 `ota-base.json` → 编 dex → 对齐 → 签名 → 校验权限。
成功标志：末行 `构建完成：.../billiards-cn-vX.Y.Z.apk`，且"仅 INTERNET ✓"。
失败常见原因：`assets/dist` 里混进 apk（脚本已处理）、`__BILLIARDS_VERSION__` 没改导致版本号解析失败。

### 步骤 6 · 打发布包

```bash
bash $SKILL/scripts/make-zip.sh              # 版本自动从 menu.html 读
```

产出 `dist/release-vX.Y.Z.zip`（含 APK、源码、文档，可离线重建；**净包约 38MB / 861 文件，上限 60MB**，耗时 1–3 分钟；SDK 默认不含，需 `WITH_SDK=1` 才打）。
脚本末尾自动跑 `verify-release-zip.py` 门禁：不缺必需文件、无 idsig/_backup/core dump/历史 apk、体积 ≤ 60MB，失败即删包退出。
在线发布页有它的下载入口，所以这一步不能省，即使不推 GitHub。
手动排障重打时，务必确认门禁输出 `✅ 发布包门禁通过`；若报缺文件或垃圾，先修 `make-zip.sh` 排除规则再重打，不要绕过门禁。

### 步骤 7 · 投放并下架旧包

```bash
cd <repo>/billiards-cn/dist
cp ../../billiards-apk/billiards-cn-vX.Y.Z.apk .
ls -l billiards-cn-v*.apk release-v*.zip | tail -6
rm -f billiards-cn-v<上一条>.apk release-v<上一条>.zip   # 只留当前版
```

从步骤 7 起 `dist/` 变了，网关闭环会自动服务新文件（无需重启）。

### 步骤 8 · 线上实测（不可跳过）

```bash
bash $SKILL/scripts/verify-live.sh X.Y.Z
```

全部 PASS 才算上线。它会核对：首页/菜单/对局/清单/APK/ZIP 的 HTTP 状态与字节数、`update.json` 版本与条目数、抽样文件 SHA-1、上一版 404。

### 步骤 8.5 · 发布后 Check List（必跑，防更新失败）

一键脚本已自动执行本节；**手动重发 / 只重打 ZIP / 只刷清单**时必须手动跑：

```bash
python3 $SKILL/scripts/check-manifest.py X.Y.Z
```

`verify-live.sh` 只抽样 3 个文件，**抓不到"清单多一条幽灵记录"**（v1.23.40 的
`_scoretest.html` 就因此漏检、导致用户端反复 HTTP 404）。`check-manifest.py`
做全量核对：清单条目在本地/线上都存在、size+sha1 一致、线上可达、无 `_` 临时条目、无漏收。

完整发布后清单（含历史事故对照表、GitHub 推送约束）见
`references/post-publish-checklist.md`。**发布完成后必须逐项过一遍。**

### 步骤 9 · 收尾核对

```bash
grep -n "__BILLIARDS_VERSION__" dist/menu.html | head -2
curl -s "https://a7b9dc0cd0da80587.app.workbuddy.host/menu.html?sharecode=I67DJCFW6E" | grep -o '1\.[0-9]*\.[0-9]*-[0-9]*'
```

三处版本必须一致：menu.html、APK 文件名、`update.json.version`。

## 验收门槛

| 项目 | 合格线 |
|---|---|
| 线上首页 / 菜单 / 对局 | 200，且无 JS 报错（改动涉及前端时用 `tools/render/smoke-*.js` 跑一遍真实 WebGL） |
| `update.json` | 200；`version` = 新版本；文件数与 `dist` 实收数一致 |
| APK 直链 | 200；`Content-Length` 与本地字节数**完全相同** |
| ZIP 直链 | 200；字节数一致 |
| 上一版 APK / ZIP | **404** |
| OTA 抽样 3 个文件 | 线上 SHA-1 = 清单里的 `h` |
| **OTA 清单全量一致性** | `check-manifest.py` 全过：清单条目本地/线上都存在、size+sha1 一致、无幽灵/漏收 |
| APK 内置基线 | `assets/dist/ota-base.json` 与线上 `update.json` 文件表完全一致（新装不重下全量） |

## 出问题怎么查

| 现象 | 多半是 | 处理 |
|---|---|---|
| 页面还是旧版本 | `index.js` 无 Cache-Control，被启发式缓存 | 页面引用加 `?v=X.Y.Z`；或强刷验证 |
| 装完还是旧版本 | 旧 APK 没删，用户下到旧包 | 重跑步骤 7、8 |
| OTA 提示"已是最新"但其实变了 | 清单没重新生成，或 APK 内基线比线上新 | 重跑步骤 4，确认 `update.json` 时间戳 |
| 新装用户首启下了全量 | 先打包 APK 后改 dist | 必须"清单→APK"顺序重来 |
| 下载页 404 | ZIP/APK 文件名与 `index.html` 里的 `data-file` 不一致 | 用 `billiards-cn-vX.Y.Z.apk` / `release-vX.Y.Z.zip` 原名投放 |
| 安装报"无法降级" | versionCode 算小了 | 查 `build-apk.sh` 的 `次版本×10+修订`，必要时 `FORCE_VERSION_CODE=` |

更多历史坑（backdrop-filter 困住 fixed、安卓手势抢 range、headless 只跑 1fps、versionCode 9 位规则）见 `references/pitfalls.md`。

## 汇报格式

发布完成后向用户交代四件事，不要贴大段日志：

1. 版本号 + 线上链接（不变的那个）
2. 这次改了什么（2–3 条）
3. OTA 增量：几个文件、多少 KB、占全量百分比
4. 验收结果一行：直链 200 / 旧包 404 / 三处版本一致
