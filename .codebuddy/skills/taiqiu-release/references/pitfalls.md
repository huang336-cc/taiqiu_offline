# 发布踩过的坑（按发生顺序）

## 版本与安装

- **versionCode 必须恒 9 位、单调递增**。算法是 `YYMMDD + (次版本×10 + 修订)`：
  `1.15.1 → 261120 + 151 = 261120151`。历史上「次版本×100」在次版本 ≥10 时溢出成 10 位；
  「日期+修订末位」只有 7 位，安卓会判为降级包直接拒装。改构建脚本时先验算三个版本。
- **`__BILLIARDS_VERSION__` 是 APK 版本号的唯一真相源**。`build-apk.sh` 从它反推
  versionName/versionCode；webpack 不会自动注入。忘了改它 → 出了新包但版本号没动，用户装完还是旧的。
- **APK 的 assets 里不能有 dist 的历史 apk**。build 脚本每次 `cp -r dist`，一个 30MB 包会被塞进
  安装包，体积翻倍。脚本已 `rm -f assets/dist/*.apk`，如果改成别的打包方式要保留这一步。

## 缓存

- **`index.js` 没有 Cache-Control**，浏览器按 Last-Modified 做启发式缓存，改完代码用户可能仍跑旧包。
  页面引用要带 `?v=<版本>`。这是"明明发布了但没生效"的第一嫌疑人。
- 网关是静态目录直出，**没有 CDN 刷新概念**：文件落到 dist 即生效，不需要重启。
  但如果看到旧内容，先怀疑浏览器缓存，再怀疑投放路径写错。

## 变更履历格式（🚨 反复踩过）

- 履历格式唯一入口是 **changelog-builder** 的 `add-changelog.js`（恒 `<ul><li>` + 写完自动 verify）。
  `taiqiu-release/scripts/add-changelog.js` 已废弃为转发器，直接调它也会转到合规入口。
- **禁止手改** `dist/changelog-data.js` / `dist/index.html` 的履历段。旧手工写法/旧脚本在 body 无 `<li>`
  时会退化成裸 `<p>`，发布页还会变成 `<p><p>…</p></p>` 无效嵌套 → 用户看到「变更履历格式乱」。
- **v2.0.21 事故（2026-12-15）**：手动分步发布时沿用了旧 `add-changelog.js`，把 v2.0.19~2.0.21
  写成裸 `<p>`（v2.0.16~2.0.18 则是「裸 `<p>` 摘要 + `<ul>` 列表」双段，verify 报裸 `<p>` 但
  `fix-changelog.js --auto` 因"已有 `<li>`"误判跳过，需手动删前半段裸 `<p>`）。根因是门禁
  `verify-changelog.js` 只在 `publish.sh` 步骤 3.5 内置，手动发布绕过了一键脚本就绕过了门禁。
  修复：旧脚本改为转发器 + SKILL.md 写明强约束 + 每次构建后必跑 verify。
- **v2.6.0 事故（2026-12-24）**：发布产物分离把 `changelog-data.js` 从 OTA 清单与 APK 白名单排除，但游戏内履历仍懒加载它 → 旧安装包内的旧副本（v2.5.6 等）一直生效，用户当前版本 2.6.0 却显示旧版履历。修复（v2.6.1）：`add-changelog.js` 同步把当前版本履历内联进 `dist/menu.html` 的 `<script id="ingameChangelog">`，游戏内直接读内联数据、不再依赖外部文件；`verify-changelog.js` 新增「内联必须存在且与 changelog-data.js 完全一致」硬门禁。禁止删除/绕过该内联块，也禁止把游戏内改回懒加载 `changelog-data.js`。
- 手动分步发布后**必须补跑** `node $CB/scripts/verify-changelog.js --dist=$DIST --since=1.14.0`，EXIT=0 才算合规。
- **高亮小结格式（v2.0.23 起硬约束）**：每条要点必须是 `<li><b>高亮小结</b>：说明</li>`，小结 1~30 字、说明非空。写法即在 body 文件里每行写「小结：说明」（add-changelog 自动包 `<b>`）；缺冒号直接报错退出。verify 对 v1.14.0 及之后所有版本校验，检查游戏内与发布页两处。2026-12-15 已修复 v1.14.0 以来的 107 个版本（游戏内 266 条 + 发布页 261 条，去重 280 条文本），当时发现 `◉<b>标题</b>正文`、`<span class="cl-tag">优化</span>…`、`<b>标题</b>。正文`、纯文本无冒号等旧写法都不合规。

## 前端

- **`backdrop-filter` 会为子元素建立包含块**，里面的 `position:fixed` 相对它定位而不是视口。
  全屏浮层/按钮必须挂在 `body` 下，否则位置永远算错。
- 原生 `<input type=range>` 在安卓 WebView 会被手势层抢事件（`pointercancel`），
  拖动会中断。改成整栏热区接管指针 + `setPointerCapture` + `touch-action:none`。
- 三球共用同一个可见 mesh 时，给标记球设 `visible=false` 会连带隐藏所有克隆体 —— 遍历时要显式放行。

## 打包与分发

> **GitHub 通道已于 2026-11-21 停用。** 发布只走「在线站点 + OTA」两条，不再推 Release、
> 不再同步源码树。下面带 🗄 的几条是当时踩过的坑，仅作留档：真要用 GitHub 时再看，
> 平时的发布流程不要读它们、也不要执行 `sync-source.js` / `make-release.js`。

- **旧包必须删**。`dist` 里同时存在 v1.15.0 和 v1.15.1 的 apk 时，用户点到旧链接就会装回旧版，
  而且他不会意识到。发布脚本每次只保留当前版本。
- **在线下载页引用了固定文件名**：`dist/index.html` 里 `href="release-vX.Y.Z.zip"`，
  改名或漏放 ZIP 会让下载按钮 404。升号后要同步改这两处（`add-changelog.js` 不管这块）。
- **ZIP 越滚越大 = rsync 缺失走了 cp -a 兜底分支（v2.0.18 血泪）**：`make-zip.sh` 靠 rsync 的
  `--exclude` 排除垃圾；沙箱里 rsync 没装时落到 `cp -a` 全拷，196 个 `.apk.idsig` + 114 个
  `_backup/*.bak` + 4 个 core dump 全进包，ZIP 从 38MB 涨到 93MB。已加三道防线：兜底统一清理、
  末尾 `verify-release-zip.py` 门禁（缺文件/垃圾/体积 >60MB 一律 exit 1）、`publish.sh` 独立复验。
  **发现沙箱无 rsync 先 `apt-get update && apt-get install -y rsync`，再打包**；门禁失败不要绕过。
  core dump 清理正则必须是 `core.[0-9]*`，别误伤 `three_core.js` 这类正常文件。

### GitHub 相关（🗄 已停用，仅留档）

- 🗄 **`git push` 在本环境不行**：`github.com:443` 超时。只有 `api.github.com`、`uploads.github.com`、
  `codeload.github.com` 可达。所以当时源码同步走 Git Data API（blob → tree → commit → ref）。
- 🗄 **读权限 ≠ 写权限**。连接器签发的是 `ghu_` token，可能只授予 `contents:read`：
  列仓库、读 tree、看 release 全部 200，但 `POST /git/blobs`、`POST /releases` 一律
  `403 Resource not accessible by integration`。当时查了很久，结论是网关代签的只读代理令牌
  （`/user/installations` 返回 0 个安装），重新授权也不会变成读写。
- 🗄 **重新授权后，环境变量里的旧令牌会让脚本继续 403**。`get_token.sh` 会把令牌写进 `~/.zshrc`，
  下次开 shell 就继承这个 8 小时有效的旧值。脚本当时改成优先向端点要「当前授权」对应的那一份。
- 🗄 **大文件不要入库**：40MB 的球桌 glb 一直没进仓库，同步脚本按 5MB 阈值跳过。真要入库得用 LFS，
  别把 release 附件塞进 git 历史。
- 🗄 **GitHub 上传附件的域名是 `uploads.github.com`**（不是 api）。API 返回 201 才算成功，
  上传后必须核对返回的 `size` 与本地一致 —— 网络中断时可能只传了一半。

## OTA 热更新

- **顺序**：先 `make-ota.js` 再 `build-apk.sh`。APK 里打的是 `ota-base.json`（内置基线），
  如果先打包后改 dist，新装用户首启会认为所有文件都变了，白下全量。
- `update.json` 必须排除 `.apk/.zip`，否则用户会被要求下载 100MB 的发布包。
- 差量判断同时比 `sha1 + size`，任一不同就重下。只比 sha 在网络传输截断时会漏判。
- 切换是原子的：文件先落 `files/ota/<version>.tmp`，校验全通过才改 `current`。
  断网/断电最坏结果是"什么都没变"，不会半新半旧。

## 验收

- **headless Chromium 的 rAF 约 1fps**，逐帧采样会漏帧。要固定 `dt=1/60` 手动驱动 update，
  或用 Xvfb + headful。
- 本机 WebGL 需要 `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader`；
  headless 下常拿不到 context，改 `headless:false` + `xvfb-run` 最稳。
- 验收不要只看"页面打开了"：要取 canvas 的 WebGL 版本、控制台 zero error、关键 DOM 文本。

## 分享码

- 所有直链都要带 `?sharecode=I67DJCFW6E`，否则 404/403。
- 拼 URL 时注意别产生两个 `?`（`/index.js?sharecode=x&v=1` 而不是 `/index.js?sharecode=x?v=1`）。
