---
name: changelog-builder
description: 变更履历生成器与强校验。当用户说「变更履历」「更新履历」「修履历格式」，或在发布/构建台球软件涉及写入 changelog-data.js、index.html 版本卡片、RELEASE_NOTES 时使用。强制所有版本履历为规范的 <ul><li> 列表格式且每条要点带 <b>高亮小结</b>：说明，杜绝裸 <p> / 嵌套 <p> 塌缩与无小结纯文本，并在构建后作为硬门禁校验，不合规禁止发布。
---

# 变更履历生成器（changelog-builder）

## 为什么存在

历史上有 12 条履历塌缩成裸 `<p>`（v1.18.10、v1.18.8、v1.13.0…），发布页还出现 `<p><p>…</p></p>` 无效嵌套，用户已多次反馈「变更履历格式错误」。根因是旧 `add-changelog.js` 的退化分支：**文案里没有 `<li>` 就整段写成裸 `<p>`**。靠人记得写 `<li>` 必然复发，因此本 skill 把格式强制作收口。

## 铁律

1. **唯一入口**：写游戏内履历（`dist/menu.html` 内联 `<script id="ingameChangelog">` 与 `dist/changelog-data.js`）和发布页卡片（`dist/index.html`）必须用本 skill 的 `add-changelog.js`，不得直接手改，也不得用旧的 `taiqiu-release/scripts/add-changelog.js`。
2. **恒为列表 + 高亮小结**：无论 body 写成单行、纯文本还是 `<li>`，输出都必须是一到多条 `<ul><li>`，且**每条要点必须是 `<li><b>高亮小结</b>：说明</li>`**（高亮小结 1~30 字，紧跟中文冒号，说明非空）。任何裸 `<p>`、无 `<b>` 前缀或缺冒号都是 bug。
3. **构建后必校验**：每次构建前端之后、发布之前，必须运行 `verify-changelog.js`；退出码非 0 时**禁止发布**，先修复。
4. **三处同步**：游戏内内联履历（`dist/menu.html`）、`dist/changelog-data.js`、发布页卡片必须同时存在、文案一致、条数一致。`changelog-data.js` 自 v2.6.0 起属发布页资源，不进 OTA/APK；游戏内展示靠 menu.html 内联，**绝不能让游戏内回退到懒加载 changelog-data.js**（旧安装包会残留旧副本）。
5. **历史豁免线**：`--since=1.14.0`（默认）。低于此版本的格式问题只警告不失败；近期版本发现裸 `<p>`、无高亮小结、小结为空/超长一律失败。若要一并修历史条目，用 `fix-changelog.js` 显式修。
6. **发布时间精确到秒**：所有面向用户的发布时间（README 当前版本行、RELEASE_NOTES 的「发布时间」、履历 `<h3>` 标题、发布页版本卡片、`update.json` 的 `releaseDate`）一律使用 `YYYY-MM-DD HH:mm:ss`，不得只写日期或时分。历史缺秒条目按完整履历中同版本的精确时间补齐；README 当前版本行由 `taiqiu-github/scripts/sync_repo.py` 在同步前自动对齐 `update.json`。

## 用法

所有脚本在 `<repo>/billiards-cn` 下执行（沙箱内为 `<repo>/dev/source/billiards-cn`），路径由脚本自动推导。`SKILL=<repo>/.codebuddy/skills/changelog-builder`（也可用 `--dist` / `WEB_DIR` 覆盖）。

### 1. 写正文要点文件

每行一条要点，**必须写成「高亮小结：说明」**（脚本会自动把冒号前包成 `<b>`）；也可带 `- ` / `• ` / `1. ` 前缀、`<li>`，或已写好 `<b>小结</b>：说明`。没有冒号的纯文本会直接报错退出：

```
修复回放卡顿：先定格首帧，再延迟播放。
修复回放进度条：部分设备上无法拖动的问题已解决。
新增全桌视角按钮：右上角一键查看整个球桌。
```

### 2. 新增版本履历

```bash
node $SKILL/scripts/add-changelog.js --version=1.18.11 --body=/tmp/body.txt
```

脚本会：解析要点 → 写 `changelog-data.js`（仅当前版本）→ 同步内联进 `menu.html`（`<script id="ingameChangelog">`）→ 追加 `changelog-full.js` → 写发布页 `<ul class="log">` → **自动调用 verify 自检**，任一环节失败即回滚退出。已存在同版本会跳过（幂等）。

### 3. 构建后硬门禁（发布流程必调）

```bash
node $SKILL/scripts/verify-changelog.js --since=1.14.0
```

退出码 0 = 全部合规；1 = 近期存在裸 `<p>` / 嵌套 `<p>` / 空 `<ul>` / 无高亮小结 / 小结为空或超长，**禁止发布**。

### 4. 修复历史坏条目

```bash
node $SKILL/scripts/fix-changelog.js --version=1.18.10 --body=/tmp/body.txt
```

原地将该版本两处履历改成列表，时间点保持不变，已是列表则跳过（幂等）。修完再跑一次 verify。

## 发布链路集成

`taiqiu-release` 的一键发布脚本已在「写文案」步骤改用本 skill 的 `add-changelog.js`，并在「构建前端」之后插入 `verify-changelog.js` 门禁。因此正常走 `publish.sh` 即自动应用本 skill，无需手动调用；但**手动改过履历文件后，发布前仍须手动跑一次 verify**。

## 验收

- `verify-changelog.js` 退出码 0，输出「变更履历格式全部合规」。
- 游戏内内联履历、`changelog-data.js`、发布页卡片三处文案一致，均为 `<ul><li>`。
- `menu.html` 必须含 `<script id="ingameChangelog">` 且 `window.__CHANGELOG_HTML` 与 `changelog-data.js` 完全相同（verify 会强制检查）。
- 无 `<p class="about-text dim">` 出现在 v1.14.0 及之后的版本里。
- v1.14.0 及之后每条 `<li>` 都是 `<b>高亮小结</b>：说明（小结 1~30 字、说明非空）。
