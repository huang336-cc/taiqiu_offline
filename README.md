<p align="center">
  <img src="billiards-cn/dist/assets/icon-512.png" alt="奥特曼的台球" width="140" />
</p>

# 奥特曼的台球 · 中文离线版

<p align="center"><b>中文</b> | <a href="README.en.md"><b>English</b></a></p>

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](https://www.gnu.org/licenses/gpl-3.0)
[![Platform](https://img.shields.io/badge/platform-Android%205.0%2B-brightgreen.svg)](#下载)
[![Permissions](https://img.shields.io/badge/权限-仅INTERNET（局域网%20%2B%20可选更新）-brightgreen.svg)](#隐私)
[![Version](https://img.shields.io/badge/version-v1.23.0-blue.svg)](../../releases/latest)

一个全中文、无广告的安卓台球游戏。基于 three.js 的真实物理引擎，内置本地 AI 对手，单机完全离线可玩；可选**局域网对战**（同 WiFi 直连），仅申请一个 `INTERNET` 权限。单机游玩不发起任何网络请求，唯一的外联是可在设置里关闭的增量更新检查。

- 当前版本：**v1.23.0**（2026-12-07）
- 玩法：八球（中式黑 8）、九球、斯诺克、独牙（中式九球 · 赛事得分制）、练习
- 电脑对手：稳健 / 激进 / 专业 三档，全部本地计算

<p align="center">
  <img src="docs/screenshots/menu.jpg" alt="主菜单 · 默认极简场景" width="49%" />
  <img src="docs/screenshots/eightball-aim.jpg" alt="八球 · 贴台击球视角" width="49%" />
</p>
<p align="center"><em>主菜单：玩法、对手、场景与球杆；八球对局：贴台击球视角（极简场景）</em></p>

<p align="center">
  <img src="docs/screenshots/eightball-plan.jpg" alt="八球 · 俯视全局" width="49%" />
  <img src="docs/screenshots/nineball.jpg" alt="九球 · 极简场景" width="49%" />
</p>
<p align="center"><em>八球俯视视角：看球位与走位；九球：开球前的球堆</em></p>

<p align="center">
  <img src="docs/screenshots/duya.jpg" alt="独牙 · 中式九球" width="49%" />
  <img src="docs/screenshots/settings.jpg" alt="设置 · 开球权与帧率上限" width="49%" />
</p>
<p align="center"><em>独牙：1~9 号菱形摆球，清台拿大金；设置里调开球权与帧率上限</em></p>

<p align="center">
  <img src="docs/screenshots/cuetheme.jpg" alt="球杆皮肤 · 20+ 套主题" width="74%" />
</p>
<p align="center"><em>球杆皮肤：随台面自动配色，另有 20 套独立主题；点选即换，再点可全屏查看 3D 实物预览</em></p>

### 五套 3D 场景

<p align="center">
  <img src="docs/screenshots/scene-min.jpg" alt="极简" width="32%" />
  <img src="docs/screenshots/scene-room.jpg" alt="室内台球厅" width="32%" />
  <img src="docs/screenshots/scene-tea.jpg" alt="中式茶室" width="32%" />
</p>
<p align="center">
  <img src="docs/screenshots/scene-cell.jpg" alt="细胞培养舱" width="32%" />
  <img src="docs/screenshots/scene-seed.jpg" alt="种子胚囊" width="32%" />
</p>
<p align="center"><em>极简（默认）· 室内台球厅 · 中式茶室 · 细胞培养舱 · 种子胚囊；在首页「球台外观 → 环境场景」一键切换，选择会被记住</em></p>

> **修改声明**
> 本作品是开源项目 [tailuge/billiards](https://github.com/tailuge/billiards) 的**衍生作品**，
> 由该项目修改而来，修改日期 **2026 年 8 月 3 日**。
> 原项目版权归 tailuge 及其贡献者所有，依 GNU GPL v3.0 授权。
> 本衍生作品同样依 **GPL-3.0** 发布。

---

## 下载

**在线发布页**：<https://a7b9dc0cd0da80587.app.workbuddy.host/?sharecode=I67DJCFW6E>

> 在线链接末尾带访问凭据 `?sharecode=I67DJCFW6E`，转发时请**整条复制**，勿删末尾参数（删掉会显示「链接不完整」）；给他人分享可发二维码图片，避免聊天软件截断查询串。

无需安装即可在浏览器中**在线试玩**，也可以在页面上直接下载最新版 APK。

### Release 附件

每个 [Release](../../releases) 带两个附件，按需取用：

| 附件 | 用途 |
|---|---|
| `billiards-cn-v1.23.0.apk` | 安卓安装包，约 17 MB，Android 5.0+ |
| `release-v1.23.0.zip` | 完整发布包：APK + 前端源码 + 构建产物 + 发布说明，约 84 MB |

安装说明与常见问题见 [`docs/安装与使用说明.md`](docs/安装与使用说明.md)。

---

## 特性

| | |
|---|---|
| **纯单机 / 局域网对战** | 默认单机离线，可选局域网对战；无账号、无广告、无内购、无统计上报。唯一外联是可选的内容更新（设置里可关闭），不携带任何设备信息 |
| **极简权限** | `AndroidManifest.xml` 仅声明一个 `INTERNET`（局域网对战专用，纯本机 TCP，不发外部请求），无存储/位置/电话/相机等任何权限，可用 `aapt2 dump badging` 自行验证 |
| **全中文** | 菜单、玩法、设置、犯规提示、结算文案全部汉化 |
| **真实物理** | 继承原项目的球体碰撞、旋转（塞）、库边反弹与摩擦模型 |
| **五种玩法** | 八球（中式黑 8）、九球、斯诺克、独牙、练习模式，规则均按中式/国际通行判罚实现；斯诺克采用真实 12 尺台面与 Ø52.5mm 球 |
| **独牙赛事得分制** | 1~9 号菱形摆球，先碰最小号、合法进 9 号赢局；每局结算：大金 +10、小金 +7、普胜 +4，犯规对手 +1，同局三犯对手再 +2 且本局结束 |
| **三档本地 AI** | 稳健、激进、专业；专业档会打组合球、翻袋、破堆，稳健/激进档带首撞自检与犯规规避，全部本地计算、无需联网 |
| **开球权可选** | 「胜方开球」（默认）或「轮流开球」，8 球 / 9 球生效；斯诺克固定由玩家先开球。轮到电脑开球时自动完成开球 |
| **画质可调** | 六档 LOD 画质系统 + 帧率上限（30 / 60 / 90 / 120 / 不限制），自动检测设备性能，低端机也能跑顺 |
| **三套界面主题** | 米白 / 绿绒 / 午夜，一键切换、全局生效并记忆，覆盖首页到游戏内操作区 |
| **二十多款球杆主题** | 屠龙斩、青龙、火麒麟、奥特曼、墨云龙阙、星核暗芒、青竹听风（写实竹节）等，含「随台面」自动配色 |
| **五套 3D 场景** | 极简（默认，米色墙 + 木地板）、室内台球厅、中式茶室、细胞培养舱、种子胚囊；室内与茶室为写实 PBR 模型，其余为程序化环境；首页选过即记入本地存档，下次启动沿用 |
| **多视角与回放** | 瞄准 / 俯视全局 / 远台三档视角，远台可旋转缩放；每局结束可回放，支持自由视角 |
| **增量自动更新** | APK 启动时按 SHA-1 差量拉取更新，通常 1~2 MB，下次启动生效；可在设置里关闭 |

---

## 引用与致谢

| 项目 | [tailuge/billiards](https://github.com/tailuge/billiards) |
|---|---|
| 作者 | tailuge |
| 协议 | GNU General Public License v3.0 |
| 基线版本 | 0.3.1 |

本项目的**物理引擎、渲染管线、规则判定、本地 AI 对手**等核心实现全部来自上述原始项目。
真实的球体碰撞、旋转、库边反弹与摩擦模型均为原作者的成果。在此向 tailuge 及所有贡献者致谢。

完整的开源声明、修改清单与第三方组件列表见 [`开源声明.md`](开源声明.md)。

---

## 主要改动

**中文本地化** — 菜单、玩法说明、设置、操作介绍、击球按钮、得分板、犯规原因、
胜负结算及斯诺克彩球名称全部汉化；新增集中式文案模块 `src/utils/i18n.ts`。

**移除联网功能** — 移除 WebSocket 多人大厅与消息中继（含 `@tailuge/messaging` 依赖）、
分数上传、遥测统计、崩溃上报、Google Fonts 外链、分享外链、局面图导出、在线分析面板。
v1.3.65 起重新加入**局域网对战**，但仅限同一局域网/直连，不发任何外部请求。

**移动端适配** — 六档 LOD 画质系统（渲染分辨率 / 抗锯齿 / 球体几何精度）、
设备性能自动检测、刘海屏安全区域适配、横屏布局优化、进球与碰撞震动反馈。

**新增功能** — 中文主菜单、内置操作介绍页、内置游戏设置面板（菜单与游戏内实时同步）、
应用内开源许可与致谢页、局域网对战、对局回放。

**安卓封装** — Android WebView 原生外壳，仅声明一个 `INTERNET` 权限（局域网对战专用：
进程内监听 TCP 端口并连接对方手机，纯本机直连，不向任何外部服务器发起请求）。

**近期版本（v1.9 ~ v1.23）**

- **独牙上线（v1.23.0）**：大厅第四张卡由「三库开伦」换成「独牙」（中式九球 · 独牙赛事得分制）。1~9 号菱形摆球、先碰最小号、合法进 9 号赢局；每局结束一次性结算：大金 +10、小金 +7、普胜 +4，犯规对手 +1、同局三犯对手再 +2 且本局结束。老存档 `lastRule=threecushion` 自动迁到独牙；开伦规则与历史回放仍保留，旧链接照样能开。
- **删除局内语言切换（v1.22.10）**：齿轮「设置」页移除「界面语言」，进入设置第一项直接是「操作」；语言仍按存档读取，之前选过英文的玩家不会被强制改回中文。大厅设置里的语言入口保留。
- **击球点弹窗不再挡操作（v1.22.9）**：横屏矮屏下「白球击球点 + 抬杆高度」改为左右两栏，高度 377px → 190px；弹窗底边固定停在底部栏上方 10px，空间不够时内部滚动，不再压住摆球/白球/相机按钮。同一版还剔除了极简场景里悬在墙面中上部的顶线/腰线/踢脚线三圈饰条。
- **默认力度与三档击球点（v1.22.8）**：默认力度由 35% 降到 20%（首杆仍是 65% 开球），白球弹窗新增「高杆 / 中杆 / 低杆」一键选点。此前做「中低杆小斯登」时母球容易跑远收不住，主要就是力度太大、击球点偏上。
- **局内与 3D 预览同步（v1.22.7）**：GLB 球杆 UV 逐杆归一化（saw 的 v 落在 0.38~1.62、butt 落在 0.62~1.38 且方向相反），局内贴图与预览终于一致；同时隐藏多余的缠线筒。
- **球杆质感与竹节（v1.22.4 ~ v1.22.6）**：凤羽鎏金、墨云龙阙、千里砚山三款重做贴图与几何细节；青竹听风按逐顶点角度调制半径做出真实竹节起伏（幅度 20%），杆尾补竹叶簇贴图。
- **真实 12 尺斯诺克球桌（v1.22.0）**：从台球房资源包导入 `snooker_table_12ft.glb`（MIT），深绿台呢 + 深胡桃木框 + 六袋皮口；玩区按 WPBSA 标准改为 3569×1778 mm、球径改为真实 Ø52.5mm，摆球 / 袋口 / 碰撞 / 滚动按新球径联动。
- **开球权与语言（v1.21.3）**：首页与局内恢复「界面语言」（v1.22.10 起只保留首页）；删除音效开关，音量跟随系统；新增「首局开球」——玩家或电脑开新对局的第一局，之后仍按胜方/轮流开球。
- **场景精简为五套（v1.20.10 ~ v1.21.2）**：沙滩与雪山两套程序化场景下线，默认改为「极简」（米色墙 + 木地板，板纹与球桌长边平行）；旧存档里的非法场景 id 自动回落到极简。
- **物理校准（v1.20.13 ~ v1.20.14）**：修掉跳球撞球后失重飞天、落地摩擦不看旋转、抬杆自旋放大 10 倍、球相切偶发卡死；台呢滚动阻力由真实值的 1/3 校正到一致（1 m/s 由滚 5.12 m 变为 1.76 m），AI 摔袋率 3.3% → 1.1%；库边不再参与穿球判定，中杆/低杆不会被反转成强高杆。
- **AI 与开球（v1.19 ~ v1.20.2）**：三档对手重写，专业档补齐组合球、一库翻袋与破堆，稳健/激进改用「通用出杆规划 + 首撞自检」——80 局八球实测：稳健 25.3 → 21.0 杆、犯规率 14.0% → 5.8%，激进 20.8 → 15.7 杆、13.4% → 3.6%。新增胜方/轮流开球，修掉电脑开球母球落袋与九球开球不散堆。
- **集球盘与回放（v1.20.3 ~ v1.20.6）**：落袋球从盘的最低点往上按 5 → 4 → 3 → 2 → 1 码放，先进袋的永远在底部；回放操作条去掉整块深色底板，默认机位 128R → 165R，整桌与集球轨道一次入画。
- **外观与分发（v1.9 ~ v1.18）**：二十多款球杆主题、三套界面主题、六档 LOD 与帧率上限；APK 支持增量自动更新，只下载变化文件（通常 1~2 MB）。

---

## 隐私

这个应用不向任何外部服务器发送数据，也不会收集任何信息：

- `INTERNET` 权限仅用于**局域网对战**与**可选的内容自动更新**：对战为进程内监听 TCP 端口并连接对方手机，纯本机直连；自动更新只访问本项目的发布站点拉取增量文件，不携带任何设备信息，关闭开关后不建立任何连接
- 无存储、位置、电话、相机等任何权限
- 所有资源（three.js、模型、音效）均打包在 APK 内，运行时零外链
- 无账号、无统计上报、无广告 SDK

单机游玩全程无网络请求，即便开启飞行模式也完全可玩（局域网对战需双方连在同一 WiFi/局域网）。

---

## 目录结构

```
billiards-cn/          游戏本体
  src/                 TypeScript 源码
    controller/rules/  规则实现（八球 / 九球 / 斯诺克 / 独牙 / 开伦）
    network/bot/       本地 AI（策略、出杆规划、组合球、翻袋、破堆）
  dist/                构建产物（可直接用浏览器打开 menu.html 试玩）
  docs/                发布说明与发布记录
  webpack.config.js    打包配置

billiards-apk/         安卓封装
  AndroidManifest.xml  应用清单（仅 INTERNET：局域网对战）
  src/                 MainActivity.java
  res/                 图标与字符串资源
  build-apk.sh         一键构建脚本

docs/                  安装说明、发布说明与截图
开源声明.md             GPL-3.0 衍生声明与第三方组件清单
```

---

## 构建

### 前端

```bash
cd billiards-cn
yarn install
node_modules/.bin/tsc --noEmit      # 类型检查
node_modules/.bin/webpack           # 打包到 dist/
```

产物为 `dist/` 下的 `index.js`、`three_core.js`、`three_module.js`、`three_examples.js`。
直接用浏览器打开 `dist/menu.html` 即可试玩，不需要起服务器。

### 安卓 APK

不依赖 Gradle，使用 Android SDK 底层工具链。需要 `platforms/android-34`、`build-tools/34.0.0` 和 JDK：

```bash
export ANDROID_SDK=/path/to/android-sdk
cd billiards-apk
./build-apk.sh
```

脚本依次执行 `aapt2 compile` → `aapt2 link` → `javac` → `d8` → `zipalign` → `apksigner`，
最后自动校验签名并打印权限清单（应仅为 `INTERNET` 或空）。若目录下没有 `release.keystore`，脚本会自动生成一个自签名调试密钥。

> **构建陷阱**：`aapt2 link` 必须显式传 `--min-sdk-version 21 --target-sdk-version 34`。
> 否则 aapt2 会按旧版兼容规则**隐式追加** `WRITE_EXTERNAL_STORAGE`、`READ_PHONE_STATE`、
> `READ_EXTERNAL_STORAGE` 三个权限，极简权限的承诺就破功了。

---

## 协议

本作品依据 **GNU General Public License v3.0** 发布，与原始项目保持一致。
协议全文见 [`LICENSE`](LICENSE)，或访问 <https://www.gnu.org/licenses/gpl-3.0.html>。

你有权自由运行、研究、修改和再分发本作品，但再分发时须遵循同样的 GPL-3.0 条款，
并须提供对应的完整源代码。

本程序不提供任何担保，使用风险由你自行承担。
