# 奥特曼的台球 · 架构说明（ARCHITECTURE）

> 本文件帮助**新会话**在拿到 `release-vX.Y.Z.zip` 后快速理解软件架构、
> 定位改动点、实现新需求、构建新 APK 并按发布规则发布到在线发布页。
> 配套文档：`BUILDING.md`（构建/发布步骤）、`PUBLISH_RULES.md`（发布纪律）。

---

## 一、项目概览

「奥特曼的台球」是基于 [tailuge/billiards](https://github.com/tailuge/billiards) 二次开发的中文离线
3D 台球游戏，技术栈 **TypeScript + Three.js（WebGL）+ webpack(swc)**。

```
release-vX.Y.Z.zip
├── source/
│   ├── billiards-cn/        ← 前端游戏（Web/APK 共用同一份源码与 dist）
│   │   ├── src/             ← TypeScript 源码（核心）
│   │   ├── dist/            ← 构建产物 + 手工静态页面（menu.html 等）
│   │   ├── package.json     ← npm 依赖（webpack/three/typescript）
│   │   ├── webpack.config.js
│   │   └── tsconfig.json
│   └── billiards-apk/       ← APK 打包工程（build-apk.sh 直接调 Android SDK 工具链）
├── sdk/                     ← Android SDK（build-tools/34.0.0 + platforms/android-34）
├── billiards-cn-vX.Y.Z.apk  ← 已构建签名的安卓安装包
├── tools/publish/           ← 发布脚本（publish.js + lib.js，零外部依赖）
├── ARCHITECTURE.md          ← 本文件（游戏/构建架构）
├── PUBLISH_ARCHITECTURE.md  ← 在线发布页架构与"另一会话重建链接"指南（本文件的补充）
├── BUILDING.md              ← 构建与发布步骤
├── PUBLISH_RULES.md         ← 发布约束
├── RELEASE_NOTES.md         ← 发版说明
└── published.html           ← 在线发布页（= dist/index.html 发布中心）
```

**三层架构**：

| 层 | 位置 | 职责 | 构建方式 |
|----|------|------|----------|
| ① Web 游戏层 | `source/billiards-cn/` | 全部玩法/渲染/UI | `webpack` → `dist/` |
| ② APK 打包层 | `source/billiards-apk/` | 把 dist 打进安卓安装包 | `build-apk.sh`（aapt2/javac/d8/zipalign/apksigner） |
| ③ 发布层 | `tools/publish/` | 发布静态站点到在线链接 | `node publish.js` |

> 三层是串行依赖：改 `src/` → webpack 生成新 `dist/index.js` → build-apk.sh 把 dist 打包进新 APK → 发布。

---

## 二、前端源码模块地图（`source/billiards-cn/src/`）

```
src/
├── index.ts                  ← 入口：装配 container / controller / view，启动对局
├── container/                ← 平台容器：浏览器适配、事件总线、主循环
│   ├── container.ts          ← 核心容器（场景创建、渲染循环、碰撞驱动）
│   └── browsercontainer.ts   ← 浏览器端装配（DOM、触摸、设备）
├── controller/               ← 玩法控制器：一局游戏的状态机
│   ├── rules/                ← 各玩法规则：eightball / nineball / snooker / threecushion / sagu / drill
│   ├── newrules/snooker.ts   ← 斯诺克新规则
│   ├── replay.ts             ← 回放（视角/进度）
│   └── playshot.ts / aim.ts / placeball.ts … ← 击球、瞄准、摆球
├── events/                   ← 事件系统（GameEvent 子类 + recorder 录播）
├── model/                    ← 物理模型：球、台桌、碰撞求解
│   └── physics/              ← 物理引擎：constants / collision / cushion / pocket / mathavan / stronge
├── network/
│   ├── bot/                  ← 单机 AI：botstrategy + strategies/（clawbreak 稳健 / thefarjaw 激进 / professional 专业）
│   └── client/               ← 离线客户端（matchresult 战绩 / session）
├── utils/                    ← 通用工具与配置
│   ├── settings.ts           ← ★ 设置系统：皮肤/画质/语言/音量 的 Schema + 持久化
│   ├── version.ts            ← ★ 版本号（构建戳，如 260826.03）
│   ├── i18n.ts               ← 中英文案
│   └── …（rack 摆球 / respot 重置 / uid / replay-encoder 等）
└── view/                     ← 渲染层：Three.js 场景、网格、贴图、UI
    ├── cuetexturefactory.ts  ← ★ 球杆皮肤贴图工厂（程序化 CanvasTexture）
    ├── tableskinfactory.ts   ← ★ 台球桌皮肤贴图工厂
    ├── scenetexturefactory.ts← 环境场景贴图工厂
    ├── sound.ts              ← ★ 程序化音效（按力度连续合成）
    ├── cue.ts / cuemesh.ts   ← 球杆模型与网格
    ├── ballmesh / balltexturefactory … ← 球模型与贴图
    ├── camera.ts / hud.ts / menu.ts ← 相机 / HUD / 菜单
    └── dom/                  ← 瞄准输入组件
```

**★ = 最常被新需求改动的文件**。

---

## 三、关键数据流

### 3.1 设置持久化
```
menu.html → menu-cn.js（菜单脚本）→ settings.ts 的 Settings schema
          → localStorage["billiards_cn_settings_v1"] → 写入 settings
          → 通过 postMessage({type:"billiards-settings"}) 通知游戏页(play.html)
```

### 3.2 皮肤切换链路（以球杆皮肤为例）
```
menu.html 卡片 DOM(data-cuetheme/data-pattern/data-c1/data-c2)
  → menu-cn.js：点击卡片 → settings.cueTheme = id → saveSettings()
  → 游戏内 settings.ts CUE_THEMES（定义 id/name/kind/swatch/accent）
  → view/cuetexturefactory.ts build(kind) → CanvasTexture 贴到球杆圆柱
```
> **新增一款皮肤 = 改 4 处**（见第四节示例一）。

### 3.3 对局流程
```
index.ts → container（渲染循环 + 物理步进）
         → controller（规则状态机：击球权、犯规、计分）
         → events（每次击球产生事件序列，recorder 记录供回放）
         → view（渲染球/台/UI，sound 播放音效）
```

---

## 四、新增需求实操指南

### 示例一：新增一款球杆皮肤（纯外观）

| 步骤 | 文件 | 改动 |
|------|------|------|
| 1 | `src/utils/settings.ts` | 在 `CUE_THEMES` 数组加一项 `{ id, name, kind, swatch, accent }`；`CueThemeDef.kind` 联合类型加该 kind |
| 2 | `src/view/cuetexturefactory.ts` | 新增 `buildXxx()` 返回程序化 CanvasTexture，并在 `build()` 的 switch 加 case |
| 3 | `dist/menu.html`（球杆主题区 `#cueThemeCards`） | 加一张卡片 `<button class="skin-card" data-cuetheme="…" data-pattern="…" data-c1="…" data-c2="…">` |
| 4 | `dist/menu-cn.js` | I18N 表加中文名/英文名；`drawCueMotif` 加该 kind 的 2D 纹样分支 |

> 注意：`menu.html` / `menu-cn.js` / `css/` 是**手工静态文件**，不在 webpack 构建链内，
> 改完直接生效；`src/` 改动需重跑 webpack。
> 约束：仅外观改动须在变更履历注明「未改动物理/挥杆动画/碰撞参数」。

### 示例二：修改物理参数（击球力度/摩擦/袋口）

| 步骤 | 文件 | 改动 |
|------|------|------|
| 1 | `src/model/physics/constants.ts` | 物理常量（重力/摩擦/恢复系数等） |
| 2 | `src/utils/physicsparams.ts` | 画质/难度相关的物理参数档位 |
| 3 | `src/controller/rules/*.ts` | 若涉及规则（如犯规判定） |

改完 → `webpack` → 重新构建 APK。

### 示例三：调整 AI 难度

| 步骤 | 文件 | 改动 |
|------|------|------|
| 1 | `src/network/bot/strategies/professional.ts` | 专业档（几何决策：候选过滤/走位/力度自适应） |
| 2 | `src/network/bot/strategies/clawbreak.ts` / `thefarjaw.ts` | 稳健档 / 激进档 |
| 3 | `src/network/bot/botstrategy.ts` | 难度分档与 AI 出杆入口 |

### 示例四：改中英文案

- 运行文案（游戏内）：`src/utils/i18n.ts`（STRINGS 双语表 + `t(key)`）
- 菜单文案：`dist/menu-cn.js`（I18N 对象）+ `dist/menu.html`（DOM 文本）
- 发布页文案：`dist/index.html`

---

## 五、构建与发布命令速查

```bash
# ── ① 构建前端（改了 src/ 才需要）──
cd source/billiards-cn
npm install --no-audit --no-fund --ignore-scripts   # 首次
node_modules/.bin/webpack --config webpack.config.js

# ── ② 构建 APK（dist 已内置时可直接跑）──
export ANDROID_SDK=/绝对路径/sdk
cd source/billiards-apk
bash build-apk.sh          # 自动同步版本号 + 打包 + 对齐 + 签名 + 校验

# ── ③ 发布到在线发布页 ──
node tools/publish/publish.js --dir /绝对路径/dist --language static
# 输出 {"shareLink":"https://…app.workbuddy.link","verified":true} 即成功
```

> 发布前必须按 `PUBLISH_RULES.md` 完成：版本号全链路迭代 + 三处变更履历 + 压缩包内容约束。
> 关于「在线发布页本身的架构、以及如何在另一个会话重建一条链接来发布它」，详见 **`PUBLISH_ARCHITECTURE.md`**。

---

## 六、常见"哪里改"速查表

| 想改什么 | 去哪改 |
|----------|--------|
| 球杆皮肤 | settings.ts (CUE_THEMES) + cuetexturefactory.ts + menu.html + menu-cn.js |
| 台球桌皮肤 | settings.ts (TABLE_SKINS) + tableskinfactory.ts + menu.html + menu-cn.js |
| 环境场景 | settings.ts (ENV_SCENES) + scenetexturefactory.ts + menu.html + menu-cn.js |
| 物理/手感 | model/physics/constants.ts + utils/physicsparams.ts |
| 玩法规则 | controller/rules/*.ts |
| AI 难度 | network/bot/strategies/*.ts |
| 音效 | view/sound.ts |
| 版本号 | src/utils/version.ts + dist/menu.html 的 `__BILLIARDS_VERSION__` |
| 在线发布页 | dist/index.html（发布中心）+ tools/publish |
| 回放 | controller/replay.ts + utils/replay-encoder.ts |
