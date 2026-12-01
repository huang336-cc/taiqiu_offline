# 奥特曼的台球 · 发布约束（Publish Rules）

> 本文件为每次「改完代码 + 构建 APK + 发布」的**强制检查清单**。
> 任何一次发布都必须先满足下方全部条目，否则视为发布不完整（尤其是版本号遗漏迭代）。

---

## 零之前置、v1.10.1 血泪教训（回放"重写"翻车，最高优先级）

用户实测后原话：**「这回放系统跟重做前一样烂，你根本就没实测，最简单的一个比分栏同步都做不好，拖动进度条球轨迹完全错误」**。v1.10.0 号称"完全重写 + ALL PASS"，实际一上手就崩。根因是**验证方式自欺欺人**，必须永不再犯：

1. **禁止用"内部状态断言"冒充实测**。v1.10.0 的验证脚本只检查 JS 内部数组（球位逐位相等、drawRange.count>0），比分选择器还写错成 `.hud-score/#hudP1`（真实 DOM 是 `#p1Score/#p2Score`，读到空数组照样"PASS"）。结果：比分晚一杆、轨迹满屏历史乱线、球杆横穿半桌、默认视角贴台面看局部——四个致命缺陷全被"ALL PASS"掩盖。
   → **回放/渲染类改动必须用真实浏览器渲染 + 真实鼠标拖拽 + 截图 + 读取 HUD 真实文本（`#p1Score/#p2Score`）来验收**，人眼看截图确认视角/轨迹/球杆/比分，禁止只跑内部断言。
2. **比分快照生效帧 = 该杆最后一个进球帧，不是杆末帧、更不是下一杆末帧**。事件流 `AIM(k)→SCORE(k)`，SCORE 描述刚结束的杆；v1.10.0 落到下一杆末帧导致进球后延迟 4~13 秒才更新比分。
3. **回放轨迹只画当前杆**，不叠加历史 ghost（旧实现 17 杆 × 每球一条铺满台面=乱线）。
4. **回放不显示球杆**（定格重建的球杆反复错位，隐藏最稳）。**默认视角必须一进入就看全球桌**（freeCam dist 至少 R*128≈4.2m），俯视切换用 snapTopView 直接跳位，不走慢速 lerp。
5. **若用户要求"安卓真机/模拟器实测"而沙箱无 KVM/无模拟器镜像**：如实说明限制，用"APK 内嵌的同一份 index.js + Chromium 真实 WebGL 渲染 + 真实交互 + 截图"作为等效验收，并明确告知用户这是同一份代码，不得谎称跑了模拟器。

验收脚本范式见 `tools/render/diagnose-replay-visual.js`（诊断截图）与 `tools/render/verify-replay-final.js`（真实交互验收）。

---

## 零、v1.9.0 血泪教训（最高优先级，违反过的真实事故）

用户明确要求：**「在线发布遇到的问题以后不要再犯」**。以下两条本次（v1.9.0）真实踩过，必须永不再犯：

1. **升网页版本号 ≠ 完成发布**。把 `menu.html` / `index.html` 升到 v1.9.0 后，
   下载用的 APK/ZIP 仍是旧包（v1.8.11），用户下载下来还是旧版本。
   → **每次升号必须同时重打 APK + ZIP**，并确认 APK 内 `versionName/versionCode`
   与网页版本号一致（用 `aapt2 dump badging xv.apk | grep version` 实测，不能只看文件名）。
2. **发布目录必须真的包含下载文件**。在线网关服务的目录里若没有 apk/zip，
   点下载必然 404。本项目 v1.8.8 已踩过一次、v1.9.0 又踩一次。
   → **发布后必须逐条实测 APK/ZIP 直链返回 `200` 且 `content-length` 与本地字节数一致**（见第五节）。
   绝不能只验证 HTML 页面能打开就算发布成功。

> 一句话纪律：**网页版本、APK 内部版本、ZIP 内容、线上可下载文件，四者必须同版本且实测可达。**

### v1.10.0 追加教训（回放重写 + 版本码位数陷阱）

3. **跨越 x.9 → x.10 时 versionCode 默认算法会产生 10 位数（超 int32 上限，非法）**。
   v1.10.0 默认算出 `2611181000`（2.61e9 > 2147483647），安卓无法安装。
   → **次版本号到两位数时，必须用 `FORCE_VERSION_CODE=261118001 ./build-apk.sh` 显式给一个
   9 位且大于上一版（261117900）的值**，构建后用 `aapt2 dump badging` 实测确认。
4. **重构核心子系统（如回放）后，自动化验证必须覆盖「用户实际抱怨的每一条」**，
   不能只测「页面能打开」。v1.10.0 回放重写的验证清单（见 `tools/render/verify-replay-v20.js`）：
   查表确定性（同比例反复 seek 球位逐位相等、无 NaN）、倍速 1/2/4 循环、进球点数量匹配+可点击、
   拖动后定格、相机旋转/缩放/俯视两态、轨迹重建、比分查表、设置还原与退出恢复、pageerror=0。
   → **任何一项失败不得发布**。

---

## 一、版本号必须迭代（核心约束）

软件对外暴露的**所有版本标识**必须在每次发布时同步升号。遗漏任何一处都会导致
「安卓设置里显示的版本、游戏内关于页版本、发布页版本」三处对不上，或停滞在旧值。

### 版本标识载体清单

| 载体 | 文件 | 字段 / 位置 | 当前值（v1.3.39） | 来源 |
|------|------|------------|------------------|------|
| 构建戳（内部） | `src/utils/version.ts` | `export const VERSION` | `260827.13` | 手动升号 |
| 显示版本（注入） | `dist/menu.html` | `window.__BILLIARDS_VERSION__` | `1.3.39-26082713` | 手动升号 |
| APK 版本名 | `billiards-apk/AndroidManifest.xml` | `android:versionName` | `1.3.39` | **由 build-apk.sh 自动从 `menu.html` 的 `__BILLIARDS_VERSION__` 反推写入** |
| APK 版本码 | `billiards-apk/AndroidManifest.xml` | `android:versionCode` | `26082713` | build-apk.sh：`日期(260827)+末位(13)` |
| 发布页标题/卡片 | `dist/index.html` | `vX.Y.Z` 文本 | `v1.3.39` | 手动升号（sed） |
| 游戏内变更履历 | `dist/menu.html` `#screen-changelog` | `<h3>vX.Y.Z …</h3>` 条目 | `v1.3.39` | 手动新增条目 |
| 发版说明 | `docs/RELEASE_NOTES.md` | 下载表 + 更新日志 | `v1.3.39` | 手动新增条目 |

### 升号规则

1. **语义版本** `vX.Y.Z`：按本次改动性质升主/次/修订号（如新增功能升 `v1.3.24 → v1.3.25`）。
2. **构建戳** `version.ts`：日期 `YYMMDD` + 当日序号，如 `260826.04`（当天第 2 次构建）。
   - 仅改末位序号即可，**保持前 6 位 `260826` 不变**，以免破坏 `uid` 等依赖该前缀的逻辑。
3. **`__BILLIARDS_VERSION__`**：格式 `语义版本-构建戳无点`，如 `1.3.27-26082604`。
   - **这是 APK 版本号的唯一真相源**：`build-apk.sh` 读此值自动写 AndroidManifest，
     因此改它就等于改 APK 版本号，**绝不可遗忘**（曾长期卡在 1.3.23）。
4. **versionCode**：`build-apk.sh` 自动算 `YYMMDD(260826) + 语义版本末位(25)` = `26082627`，无需手填。

### ⚠️ 最容易漏的两处

- `dist/menu.html` 里的 `window.__BILLIARDS_VERSION__` —— **硬编码字符串，webpack 不自动注入**，
  必须手动改成最新值，否则 APK 的 versionName/versionCode 不会迭代。
- `src/utils/version.ts` 的 `VERSION` 戳 —— 改了功能但忘了升戳，会导致构建产物标识陈旧。

---

## 二、变更履历必须同步更新（三处）

每次发布前，以下三处都必须补上本次变更的条目（含版本号、日期、要点）：

1. **游戏内「变更履历」**：**`dist/changelog-data.js` 的 `window.__CHANGELOG_HTML`**（⚠️ v1.5.0 起已从 menu.html 抽离，
   menu.html 里已无履历正文，改 menu.html 不会生效！），在列表**最顶部**插入新 `<div class="setting-group">`，
   标题形如 `<h3>v1.3.25 · 2026-08-26 16:23:00</h3>`。
2. **发布中心**：`dist/index.html` 的「当前版本」`<details class="ver-item current">` 描述。
3. **发版说明**：`docs/RELEASE_NOTES.md` 的「下载」表 + 「更新日志」段。

仅外观类改动（如球杆皮肤）须在其中注明「未改动物理 / 挥杆动画 / 碰撞参数」。

---

## 二·补、两条反复复发的问题（最高优先级，用户明确要求写入约束）

> 这两类问题**反复出现**，每次都要用户花时间发现并反馈，用户已明确要求固化成约束。
> 发布前必须逐条核对，违者视为发布不完整。

### A. OTA 更新"显示成功却仍是旧界面"——必须从架构上保证自愈

**事故记录**：v1.17.3 → v1.17.7 连续多版，用户更新后仍是老界面（竖排窄卡 / 玩法双高亮），
反复回退重修。根因不在 UI 代码，而在 OTA 分发层：

1. 旧 `HotUpdater.localHashes()` 只读 `_manifest.json` **声明**的哈希，不核对磁盘真实文件。
   设备一旦进入「清单指针推进了、覆盖文件没落全」的坏状态，`plan()` 永远算出"无需下载"，
   **坏状态永不自愈**。
2. `runCheck()` 里 `compareVersion(remote, cur) <= 0` 直接返回"已是最新"，坏状态连检查都进不去。
3. `OtaCore.apply()` 旧实现把新版本目录重建为"只含相对上一版增量文件"，
   更早版本覆盖过、本版未变的文件丢失，`open()` 回退到旧的 assets 基线 → 旧界面。

**强制约束**：

- 本地状态判定必须用 `OtaCore.inspect()`（按磁盘真实文件 + assets 基线校验），
  **绝不允许**再直接用清单声明的哈希作为"已生效"依据。
- 更新检查必须**先做完整性自检**，发现 broken 立即自愈重下；即使版本号 `<=` 当前版本，
  也要先修复坏状态，不能一句"已是最新"返回。
- `apply()` 必须**继承当前版本目录的完整覆盖集**再叠加本次增量、处理 deleted，
  绝不允许把新版本目录做成"只有增量"的残缺目录。
- OTA 壳逻辑（`OtaCore.java` / `HotUpdater.java`）的任何改动，必须先跑
  `tools/OtaTest.java`（JVM 端到端，`javac + java OtaTest`），**全部用例通过**才能发布。
  测试须覆盖：坏状态检测、自愈重下、继承修复、坏包保护、断网保护。

### B. 游戏内版本履历必须"连续 + 格式统一"

**事故记录**：v1.17.x 履历缺了 v1.17.2 / v1.17.3，且 v1.17.6/7/8 用行内 `<div style>` + `<p>`，
与历史 `<ul class="about-text dim"><li>` 格式不一致，用户反馈"履历缺了且格式错误"。

**强制约束**：

- 履历真源是 **`dist/changelog-data.js`**（不是 menu.html！），必须随每次发布补条目。
- 版本号必须**连续**：从当前版本往前每一版都要有条目，不得跳号、不得从中间开始（
  曾出现"从 v1.17.6 开始"缺前面的）。发布前用脚本解析 `__CHANGELOG_HTML` 核对连续性。
- 格式必须**统一**：一律用 `<ul class="about-text dim"><li>…</li></ul>`，
  禁止混入行内 `style` / `<p>` / `<div>` 等异构结构。
- 履历正文必须是合法 JS 字符串字面量（`json.loads` / `node -e` 可解析），发布前验证。

---

## 三、发布前 Checklist（必须逐项打勾）

```
[ ] 1. src/utils/version.ts 的 VERSION 戳已升号（保持前 6 位 YYMMDD 不变）
[ ] 2. dist/menu.html 的 window.__BILLIARDS_VERSION__ 已升号（格式 X.Y.Z-YYMMDDNN）
[ ] 3. dist/index.html 所有 vX.Y.Z 文本已升号（标题 / 卡片 / 当前版本描述）
[ ] 4. 游戏内变更履历（**dist/changelog-data.js 的 __CHANGELOG_HTML**，非 menu.html）已新增本次版本条目
        · 版本号连续无跳号（脚本核对 vX.Y.Z 每一版都在）
        · 格式统一为 <ul class="about-text dim"><li>，无行内 style / <p>
        · JS 字符串字面量可解析（json.loads / node 通过）
[ ] 5. 发布中心当前版本描述已更新
[ ] 6. docs/RELEASE_NOTES.md 下载表 + 更新日志已更新
[ ] 6b. OTA 壳逻辑有改动时，tools/OtaTest.java 全部用例通过（含自愈 / 继承 / 坏包 / 断网）
[ ] 7. 重新执行 release.sh：构建 APK 时确认日志显示
        「将 AndroidManifest 的 versionName/versionCode 同步为 X.Y.Z / 2608xxxx」
[ ] 8. 发布后在线页验证：
        · 发布页标题为最新 vX.Y.Z
        · 游戏内变更履历含最新条目
        · 解包 APK（或 aapt dump badging）确认 versionName/versionCode 为最新值
[ ] 9. release 压缩包仅含：source/ + sdk/ + *.apk + RELEASE_NOTES.md + PUBLISH_RULES.md + BUILDING.md + published.html
[ ] 10. **把新 APK / ZIP 放进网关真正服务的目录**（见第五节），否则下载链接必然 404
```

---

## 五、下载目录的真源（v1.8.8 踩坑记录，务必遵守）

对外网关（`*.app.workbuddy.host`）**不是**把 `publish-online/` 或 `publish-site/` 直接挂出去，
而是由 `/workspace/.cloudstudio` 里的 `[[app]] cmd` 决定：

```
cd "/workspace/dev/source/billiards-cn/dist" && python3 -m http.server 3000 ...
```

即 **`dev/source/billiards-cn/dist/` 才是对外可见的 Web 根目录**。`publish-online/`、
`publish-site/` 只是本地留存副本，改它们不影响线上。

由此产生的坑（v1.8.8 真实发生）：`dist/index.html` 已升到 `v1.8.8`，但 `dist/` 下只有
`v1.8.6` / `v1.8.7` 的 apk 与 zip，点下载 → **HTTP 404**。

**每次发布必做**：

1. 把 `billiards-cn-vX.Y.Z.apk`、`release-vX.Y.Z.zip` 复制进 `dist/`；
2. 删掉 `dist/` 里的旧版本 apk / zip（避免误下旧包、也避免链接与实物对不上）；
3. `dist/` 内的 `index.html`、`menu.html`、`play.html`、`index.js`、`css/` 必须是本次构建产物；
4. 用**外网域名**实测（不要只测 localhost）：

```bash
H="https://a7b9dc0cd0da80587.app.workbuddy.host"
SC="I67DJCFW6E"          # 当前有效分享码；分享码换了 403 会变 404 的观感
curl -s -o /dev/null -w "%{http_code} %{size_download}\n" "$H/billiards-cn-vX.Y.Z.apk?sharecode=$SC"
curl -s -o /dev/null -w "%{http_code} %{size_download}\n" "$H/release-vX.Y.Z.zip?sharecode=$SC"
```

期望：`200` 且字节数与本地文件**完全一致**（APK ≈ 14,333,605；ZIP 随版本变化）。

**状态码判读**：

| 现象 | 含义 | 处理 |
|------|------|------|
| `404` | 该路径下文件不存在 | 把包复制进 `dist/`（本节第 1 步） |
| `403` | sharecode 失效 / 被丢 | 页面用 `location.search` 里的码；兜底常量在 `dist/index.html` 的 `SC_FALLBACK` |
| `200` 但进度条 0% | 下载器接管丢了 cookie | 页面已改为 fetch 流式 + URL 带 sharecode，仍异常则用「复制下载链接」 |

---

## 四、压缩包内容约束

`release-vX.Y.Z.zip` **只放必要产物**，不得塞入整个网页目录：

```
release-vX.Y.Z.zip
├── source/                  # 源码
│   ├── billiards-cn/src/    # 前端 TypeScript 源码
│   └── billiards-apk/       # APK 构建脚本与工程（白名单：src/res/renderstub + 构建脚本 + keystore）
├── sdk/                     # Android SDK（build-tools / platforms）
├── billiards-cn-vX.Y.Z.apk  # 已构建签名的安卓安装包（versionName/versionCode 已迭代）
├── RELEASE_NOTES.md         # 发版说明
├── PUBLISH_RULES.md         # 发布约束文件
├── BUILDING.md              # 构建指南（新环境依赖 + 构建步骤）
└── published.html           # 发布中心着陆页（= dist/index.html）
```

> 本约束文件随每次发布一并纳入压缩包，作为团队 / 后续会话的发布纪律依据。

### 禁止垃圾文件进入压缩包（v1.18.3 补充，最高优先级）

> 事故记录：v1.18.2 压缩包里混进了 2 个 core dump（`core.18335`/`core.18446`，共 755MB）和 81 个历史 `.apk.idsig`，
> 把 ZIP 撑到 107MB。core dump 是崩溃转储、idsig 是可再生的签名缓存，对用户零价值，纯属垃圾。

- **打包前必须清理以下垃圾，一律不得进 ZIP**：
  - `core`、`core.*` 等崩溃转储（在 `source/billiards-cn/` 下曾出现两个 377MB 的 core）；
  - `*.idsig`（签名校验缓存，每个约 240KB，历史版本累积可达数十个）；
  - 工程目录里的历史 `billiards-cn-v*.apk`（正式 APK 只保留 ZIP 顶层那一个）；
  - `node_modules/`、`.map`、`*.log`、`*.tmp`、`__pycache__/`.DS_Store 等构建/系统缓存。
- **只按上面的白名单结构打包**：`source/billiards-apk/` 仅含 src/res/renderstub + 构建脚本 + keystore，不得带任何历史 apk/idsig。
- **发布前用命令自检**，输出必须为 0：
  ```bash
  unzip -l release-vX.Y.Z.zip | grep -cE 'core\.[0-9]+|\.idsig'   # 期望 0
  find source/billiards-apk -name '*.idsig' | wc -l                # 期望 0
  find source/billiards-cn -maxdepth 1 -name 'core*' | wc -l       # 期望 0
  ```
- 从源头上不要在项目目录里留 core dump（发现即删）；构建产物缓存（idsig/历史 apk）在打包 staging 阶段用白名单过滤，不直接 `cp -a` 整个工程目录。


---

## 五、每次发布后必须把在线链接发给用户（核心交付）

**用户明确要求：每次发布都要把在线链接发给他。** 这是发布的最后一步，不得省略。

- 外网发布域名与分享码见第三节（`https://a7b9dc0cd0da80587.app.workbuddy.host` / `SC=I67DJCFW6E`）。
- 交付给用户的必须是**完整链接**（含 `?sharecode=...`），因为网关只认该参数，裸域名会显示「链接不完整」：

```
https://a7b9dc0cd0da80587.app.workbuddy.host/?sharecode=I67DJCFW6E
```

- **转发截断风险**：聊天软件/剪贴板常吞掉 `?` 后的查询串。发给用户时须提醒「整条复制、勿删末尾参数」。若用户要转发给他人，附二维码图片（完整链接编码在图形里，转发图片不会被截断）：二维码生成脚本思路见 `/workspace/billiards-qr-home.png`，分享卡片页 `billiards-share-hub.html`。
- 每次发布答复中：先给出当前版本号与完整在线链接，再附 APK/ZIP 下载直链（同样带 sharecode）。


---

## 回放性能（v1.17.9 血泪教训）

> 回放"能看"不等于"流畅"。曾长期存在的卡顿根因与铁律，改动回放前必读：

- **轨迹必须增量绘制**：`ReplayTraceLayer.rebuild()` 禁止每帧从杆首全量重画整杆轨迹
  （旧实现每帧 O(杆内帧数×球数)，`Trace.addPoint` 每次触发 `needsUpdate`，越播越卡）。
  同杆且光标前进 → 只在末尾追加新增采样点；seek / 跨杆 / 倒退 → 全量重建。
- **FramePlayer 必须按帧号去重**：设备刷新率常高于回放 60fps，同一帧的重复 tick 直接返回。
  seek / 跳帧 / 重播走 `force=true`。
- **每帧只 `locate()` 一次**：禁止每球 `readBall`/`readState` 各自 locate（16 球 32 次遍历）。
- **等价性必须单测**：增量与全量的每球绘制调用序列须完全一致，覆盖 1x / 4x / 倒退 / 跨杆；
  并跑性能基准确认调用量下降。再按"零之前置"用真实浏览器拖拽 + 截图验收。


---

## 原生弹窗必须跟随游戏主题（v1.18.0 约束）

- 游戏内 HTML 弹窗用 CSS token（--ui-*）跟随 felt/ivory/midnight；但 **APK 原生 AlertDialog 走系统默认白底**，必须单独主题化，否则与游戏割裂。
- 所有原生弹窗（更新询问 / 更新完成 / 壳升级引导 / 致命错误）统一走 `ThemedDialog.java`，禁止再直接 `new AlertDialog.Builder(...)`。色板须与 `dist/css/theme-tokens.css` 的 --ui-panel-* / --ui-btn-* 保持一致。
- 主题来源：`window.__upd.setTheme(t)` 桥接，由 `ota-ui.js`（页面加载读 `<html data-ui-theme>`，含 ?theme= 选稿）与 `menu-cn.js` 的 `applyUiTheme`（用户切换）上报，持久化到 SharedPreferences；新增弹窗种类时也要保证在主题上报后显示。
- 本工具类是 Java 壳改动，发布必须带 `MIN_SHELL`。改原生弹窗后须：Java 全源码编译通过 + 色板一致性单测 + 主题上报链路浏览器验证。


---

## 主题感知配色禁用硬编码（v1.18.1 约束）

- 凡是三套主题（felt/ivory/midnight）共用的 UI 规则，**禁止把某一主题的硬编码色值**（如象牙白 `#fffdf7`）写进渐变/底色/描边——否则在另外两套主题下会割裂。
- 高亮底色必须与主题深浅联动：`color-mix(in srgb, var(--gold) N%, var(--panel-solid))`，用主题 token（--panel-solid / --bg-* / --gold-*）作基底，禁止写死具体色值。改动前须用浏览器读取三主题 computed style，确认底色互不相同且深色主题确实变暗。
- 通用规则若需 `!important` 覆盖旧样式，带 `html body #screen-home` 前缀；主题差异只允许通过 `var(--*)` token 引入。


---

## 弹窗按钮 / 规则联动 / 系统音量（v1.18.2 约束）

- **原生弹窗按钮必须主次分明**：禁止多个按钮用同一块实心色紧贴成条。主操作（positive）实心强调 + 加粗，次操作描边幽灵按钮，按钮间留 margin，按钮栏背景置透明。`ThemedDialog.styleButton()` 已实现，新增弹窗沿用。
- **规则页必须随当前玩法刷新**：进入 `#screen-rules` 走 `ensureRulesBody()`，默认按 `selectedRule` 填充；禁止优先用残留的 `currentRuleForLang`（切换玩法后会显示旧规则）。点单张玩法卡「规则」按钮时用 `rulesPinnedRule` 钉住指定玩法。改规则/玩法切换逻辑后须跑玩法切换验收（八球/斯诺克/三库开伦）。
- **音效音量跟随系统**：禁止在游戏内用 `settings.volume` 缩放每个音效（旧存档非 1 会压低音量、与系统脱节）。`sound.ts` 只看 `settings.sound` 开关，响度交给系统层；设置页不得出现音量滑块，仅保留音效开关。

### v1.18.6 约束：力度条必须随主题同步（最高优先级）

> 事故记录：力度条 `.power-fill` 长期硬编码橙红 `#ffb84a→#ec2a2a`，轨道硬编码浅黄，
> 三主题一律同一套色 —— 在 felt/midnight 深色主题下格外扎眼、与底部栏/比分卡的
> 主题语言脱节。用户明确要求渐变色随主题同步、风格统一协调。

- **力度条渐变必须从主题强调色派生**：三套主题（ivory 黄铜金 / felt 黄铜金 / midnight 电光紫）
  各自在 `theme-tokens.css` 定义一组 `--power-fill-1..4` + `--power-glow` + `--power-track-1/2` + `--power-ball-ring`，
  四段渐变低力度浅、高力度深，保留力度语义。
- **禁止在力度条覆盖段硬编码固定色**：`ui-theme-play.css` 里 `.power-fill/.power-track/.power-ball`
  必须走 `var(--power-*)`，不得再写死橙红/浅黄字面量（旧色 #ffb84a/#ff8a3a/#ff5a3a/#ec2a2a/#ffe6c2/#f0c584 一律禁止）。
- **只改颜色不改尺寸**：力度条的像素级布局（轨道宽度 260px 下限、38px 球、百分比固定 78px）经过真机调参，
  改尺寸必回归；本次只换配色。
- **回归测试必须覆盖**：`tools/PowerBarThemeTest.py`（35 项）必须全绿，且三主题各渲染一张力度条截图
  目视确认渐变与对比度，否则不得发布。

### v1.18.4 约束：弹窗不得出现黑边（最高优先级）

> 事故记录：v1.18.3 弹窗虽改为自绘，但截图显示自绘卡片四周仍有一圈深色黑边（右下更粗）。
> 根因是 `AlertDialog` 默认在 `decor/content/contentPanel` 各层自带深色背景 + 内边距 + elevation 投影，
> 即使 window 背景设为透明，这些祖先层仍会从自绘卡片四周透出。

- **自绘弹窗必须清理祖先容器**：`styleWindow` 在 `show` 之后必须把内容视图的所有祖先容器
  （`decor` / `content` / `contentPanel`）背景置为 `ColorDrawable(0x00000000)`、padding 归零，
  并反射调用 `View.setElevation(0f)` 关闭投影。三者缺一都可能回退黑边。
- **禁止只在 window 层设透明背景就以为万事大吉**：`w.setBackgroundDrawable(透明)` 不足以消除黑边，
  必须同时 `stripAncestorChrome(content)` 清理祖先链。
- **反射调用要 try/catch 兜底**：stub 未声明 `setElevation`，用 `View.class.getMethod(...)` 反射；
  任何一层不支持都不能让弹窗崩溃或不显示。
- **回归测试必须覆盖**：`tools/PopupFixTest.py` 的「去黑边」断言组（7 项）必须全绿，
  否则不得发布。任何弹窗改动都要重跑该脚本 + Java 全源码编译。


---

## 弹窗必须自绘 + 手动检查必达（v1.18.3 约束，最高优先级）

> 背景：v1.18.2 更新弹窗在象牙纸主题下正文区变「黑底黑字」看不清，且点「检查更新」偶发不弹窗。两条都反复复发，必须从架构上根治。

- **原生弹窗一律自绘，禁用系统默认布局**：`ThemedDialog` 必须用 `AlertDialog.Builder.setView()` + 纯代码 `LinearLayout` 自绘整块内容，**禁止**再用系统 `setTitle/setMessage/setPositiveButton` 及 `getButton/alertTitle/message/buttonPanel` 等系统视图 id。根因：系统 contentPanel 自带底色，与事后设置的文字色分属不同层级，浅色主题下会出现「深底配深色字」的对比色 bug。
- **色对同源**：背景渐变、标题、正文、按钮文字色必须取自**同一个 Palette 对象**，每套主题的「底色/文字色」成对设计（ivory 浅底深字、felt/midnight 深底浅字）。禁止任何一处单独写死色值或改用系统色。新增主题/弹窗种类必须跑对比度校验（底/字亮度差 > 90，深浅相反），并与 `theme-tokens.css` 的 --ui-* 保持一致。
- **弹窗尺寸要小**：宽度上限 `min(340dp, 屏宽×86%)`，高度随内容自适应，正文用 `ScrollView` 可滚动；禁止让系统默认布局把弹窗撑到接近满屏。按钮主操作整行实心、次操作并排描边。
- **手动检查必达，禁止吞弹窗**：`showAskDialog()` 内**禁止** `if (busy) return;`——弹窗经 `ui.post` 异步显示，与检查线程 finally 的 `busy=false` 存在竞态，主线程先执行就会静默丢弃。busy 只用于防并发检查，不拦弹窗。
- **busy 期间的手动检查要补跑**：用户点「检查更新」若撞上 busy，必须记 `pendingManualCheck=true`，并在检查线程 finally 里 `busy=false` 后补跑一次 `check(true)`，保证结果弹窗必达；不得只 toast 后丢弃。改动后须跑 `tools/PopupFixTest.py`（28 项）与 OtaTest（44 项）全绿。


---

## 永久免重装护栏（结构优化 v1.18.6 后，最高优先级）

> 背景：用户核心诉求是「功能更新后不要再让用户重装 APK」。经代码分析确认一条硬真相：
> **是否重装只取决于 `update.json` 的 `minShell` 是否上调，与文件行数/代码结构无关。**
> OTA 只能替换 `dist/` 下的前端资源；Java 壳编译进 APK 的 dex，老壳用户拿不到任何 Java 改动。
> 因此：新功能只要全部落在前端，`minShell` 就永不上调，用户永久免重装。

- **新功能一律前端实现**：任何新玩法 / 新外观 / 新规则 / 新设置 / 新界面，必须写在
  `src/` 的 TypeScript 或 `dist/` 的 html/css/js 里，经 webpack 构建后走 OTA 热更。
  **禁止**为新增业务功能而修改 Java 壳（`MainActivity` / `HotUpdater` / `OtaCore` /
  `ThemedDialog` / `LanBridge` / `LanServer` / `NativeWsClient`）。
- **Java 壳冻结**：壳代码只承担 WebView 容器、OTA 下载校验、原生弹窗、局域网原生通道这四类
  稳定基础设施。除非修复**壳级 bug**（如 OTA 崩溃、弹窗黑边、WebView 渲染失败），
  否则不得改动。任何 Java 改动都必须有明确的 bug 单号或问题描述，并在发布说明里写明。
- **minShell 上调是受控动作**：`update.json` 的 `minShell` 一旦上调，全体用户下次更新会被强制
  重装 APK。上调前必须同时满足：① Java 壳确有本次必需的改动；② `tools/OtaTest.java`
  全部用例通过；③ 已构建新 APK 并同步到下载目录；④ 发布说明明确告知用户需重装。
  单纯的前端版本迭代（version 递增）**绝不允许**带上一个更高的 minShell。
- **结构优化不等于免重装**：拆分 TS 大文件只是可维护性改进，既不会导致重装、也不会带来
  免重装能力。不要以「优化结构」为名去改 Java 壳或上调 minShell。
- **拆分源码必须守行为不变**：任何 TS 文件拆分后，必须 ① `npm run dev` 构建成功；
  ② `node tools/RefactorSnapshot.js dist /tmp/after.json` 抓取的结构性信号与拆分前基线
  逐字段一致（菜单/对局页 DOM、全局对象、错误数均为 0）；③ 对外导出符号经重新导出保持
  外部 import 零改动。三者缺一不可，否则回滚。
- **发布前自检**：发布脚本 / Checklist 必须核对：本次 diff 若含 `*.java` 改动 → 必须同步
  上调 minShell 并走全量回归；若只有 `src/*.ts`、`dist/*` 改动 → minShell 必须维持不变。

- **变更履历格式由 changelog-builder 唯一收口**：`dist/changelog-data.js` 与 `dist/index.html`
  版本卡片的写入必须用 `/root/.codebuddy/skills/changelog-builder/scripts/add-changelog.js`，
  禁止手改或复用旧的 `taiqiu-release/scripts/add-changelog.js`（它有「无 <li> 就退化成裸 <p>」
  的缺陷，已导致 v1.18.10/v1.18.8 等 12 条履历格式塌缩、用户多次反馈）。生成器恒输出
  `<ul><li>`，自写入起自检。
- **构建后强制门禁**：`publish.sh` 已在构建前端后插入 `changelog-builder/scripts/verify-changelog.js
  --since=1.14.0`；近期版本出现裸 `<p>` / 嵌套 `<p>` / 空 `<ul>` 一律 exit 1 **禁止发布**。
  手动改过履历文件后，发布前必须手动跑一次该校验。历史坏条目用 `fix-changelog.js --version=X --auto` 修。


- **发布页结构强制门禁（v1.18.18 黑屏事故后新增）**：`dist/index.html` 里 `.wrap` 之外的
  多余 `</div>` 会让浏览器提前闭合 `.wrap`，后面几十张更新要点卡片被提到 `body` 下；`body`
  是 `flex/row`，卡片横向铺开 6000px，`.wrap` 被挤到 `x=-2817`，**整页全黑**。
  `publish.sh` 已在 `sync-download-links.js` 之后插入
  `node tools/publish/check-index-dom.js --file=dist/index.html`，校验「`.wrap` 唯一、
  所有 `.card` 都在 `.wrap` 内、无 `</div></p>`、`<div>` 开合相等」，不通过直接 exit 1。
  发布页文案（体积、包内容说明）改动后同样要跑一次，并重跑 `make-ota.js` 刷新哈希。

- **下载链接同步只改文件名，不整行替换**：`sync-download-links.js` 曾用
  `line.split("v"+oldVer).join("v"+newVer)`，把更新要点正文里的「与 v1.18.17 完全一致」
  改成了「与 v1.18.18 完全一致」。现改为只替换 `billiards-cn-vX.Y.Z.apk` 与
  `release-vX.Y.Z.zip` 两种文件名形态，并按实际文件大小刷新「约 XX MB」标注。
