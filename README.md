<p align="center">
  <img src="billiards-cn/dist/assets/icon-512.png" alt="奥特曼的台球" width="140" />
</p>

# 奥特曼的台球 · 中文离线版

<p align="center"><b>中文</b> | <a href="README.en.md"><b>English</b></a></p>

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](https://www.gnu.org/licenses/gpl-3.0)
[![Platform](https://img.shields.io/badge/platform-Android%205.0%2B-brightgreen.svg)](#下载)
[![Permissions](https://img.shields.io/badge/权限-仅INTERNET（局域网%20%2B%20可选更新）-brightgreen.svg)](#隐私)
[![Version](https://img.shields.io/badge/version-v1.20.6-blue.svg)](../../releases/latest)

一个全中文、无广告的安卓台球游戏。基于 three.js 的真实物理引擎，内置本地 AI 对手，单机完全离线可玩；可选**局域网对战**（同 WiFi 直连），仅申请一个 `INTERNET` 权限。单机游玩不发起任何网络请求，唯一的外联是可在设置里关闭的增量更新检查。

- 当前版本：**v1.20.6**（2026-12-02）
- 玩法：八球（中式黑 8）、九球、斯诺克、三库开伦、练习
- 电脑对手：稳健 / 激进 / 专业 三档，全部本地计算

<p align="center">
  <img src="docs/screenshots/menu.jpg" alt="主菜单 · 开局设置" width="49%" />
  <img src="docs/screenshots/eightball-aim.jpg" alt="八球 · 贴台击球视角" width="49%" />
</p>
<p align="center"><em>主菜单：玩法、对手难度、球台外观；八球对局：贴台击球视角</em></p>

<p align="center">
  <img src="docs/screenshots/eightball-plan.jpg" alt="八球 · 俯视全局" width="49%" />
  <img src="docs/screenshots/nineball.jpg" alt="九球 · 中式茶室" width="49%" />
</p>
<p align="center"><em>八球俯视视角：看球位与走位；九球对局：中式茶室场景</em></p>

<p align="center">
  <img src="docs/screenshots/snooker.jpg" alt="斯诺克 · 红球堆" width="49%" />
  <img src="docs/screenshots/threecushion.jpg" alt="三库开伦 · 沙滩球台" width="49%" />
</p>
<p align="center"><em>斯诺克：22 颗球与红球堆；三库开伦：无袋三球台</em></p>

<p align="center">
  <img src="docs/screenshots/cuetheme.jpg" alt="球杆主题" width="49%" />
  <img src="docs/screenshots/settings.jpg" alt="设置 · 开球权与帧率上限" width="49%" />
</p>
<p align="center"><em>20+ 套球杆主题可单独替换；设置里调开球权与帧率上限</em></p>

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
| `billiards-cn-v1.20.6.apk` | 安卓安装包，约 16 MB，Android 5.0+ |
| `release-v1.20.6.zip` | 完整发布包：APK + 前端源码 + 构建产物 + 发布说明，约 77 MB |

安装说明与常见问题见 [`docs/安装与使用说明.md`](docs/安装与使用说明.md)。

---

## 特性

| | |
|---|---|
| **纯单机 / 局域网对战** | 默认单机离线，可选局域网对战；无账号、无广告、无内购、无统计上报。唯一外联是可选的内容更新（设置里可关闭），不携带任何设备信息 |
| **极简权限** | `AndroidManifest.xml` 仅声明一个 `INTERNET`（局域网对战专用，纯本机 TCP，不发外部请求），无存储/位置/电话/相机等任何权限，可用 `aapt2 dump badging` 自行验证 |
| **全中文** | 菜单、玩法、设置、犯规提示、结算文案全部汉化 |
| **真实物理** | 继承原项目的球体碰撞、旋转（塞）、库边反弹与摩擦模型 |
| **五种玩法** | 八球（中式黑 8）、九球、斯诺克、三库开伦、练习模式，规则均按中式/国际通行判罚实现 |
| **三档本地 AI** | 稳健、激进、专业；专业档会打组合球、翻袋、破堆，稳健/激进档带首撞自检与犯规规避，全部本地计算、无需联网 |
| **开球权可选** | 「胜方开球」（默认）或「轮流开球」，8 球 / 9 球生效；斯诺克固定由玩家先开球。轮到电脑开球时自动完成开球 |
| **画质可调** | 六档 LOD 画质系统 + 帧率上限（30 / 60 / 90 / 120 / 不限制），自动检测设备性能，低端机也能跑顺 |
| **三套界面主题** | 米白 / 绿绒 / 午夜，一键切换、全局生效并记忆，覆盖首页到游戏内操作区 |
| **二十多款球杆主题** | 屠龙斩、青龙、火麒麟、奥特曼、墨云龙阙、星核暗芒等，含「随台面」自动配色 |
| **七套 3D 场景** | 室内台球厅、沙滩、雪山、中式茶室、细胞培养舱、种子胚囊、极简；室内与茶室为写实 PBR 模型，其余为程序化环境 |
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

**近期版本（v1.9 ~ v1.20）**

- **AI 重做（v1.19 ~ v1.20）**：三档对手全部重写。专业档补齐组合球、一库翻袋与破堆，
  进攻阈值按实测命中率标定（0.72 → 0.65）；稳健与激进档改用「通用出杆规划 + 首撞自检」，
  八球球堆对局 80 局实测：稳健从 25.3 杆降到 21.0 杆、犯规率 14.0% → 5.8%；
  激进从 20.8 杆降到 15.7 杆、犯规率 13.4% → 3.6%。
- **集球盘码放（v1.20.4 ~ v1.20.6）**：落袋的球不再散在盘的四角或两三颗叠在一点。
  槽位从盘的最低点（外沿、低侧壁）往上堆：第一排贴住低侧壁、从中间向两侧排开（最多 5 颗），
  排满才往上叠，依次 5 → 4 → 3 → 2 → 1。单颗球停在最低点，先进袋的球永远在底部；
  球越多越往上长，第 k 颗球的位置只由 k 决定，不会整堆同时换位。盘内可用范围按模型实测收紧，
  球底贴在盘面上；回放拖进度时的快照用同一套摆法。
- **回放与首页（v1.20.3）**：回放底部操作条去掉整条深色底板，只留进度条与「暂停 / 倍速 / 俯视」独立按钮；
  默认机位 128R → 165R，整桌与两侧集球轨道一次入画，每次进回放复位，调一次角度即可看到集球盘。
  首页玩法顺序改为 8 球置顶并默认选中，上次选过的玩法仍会记住。
- **设置清理（v1.20.1 ~ v1.20.2）**：删掉局内「设置 → 声音」里残留的音量滑块（v1.18.2 只删了首页那份），
  音量统一交给系统音量键；局内帮助页与静态资源加上构建戳，改版后不再被浏览器旧缓存卡住。
- **开球权（v1.20.0）**：新增「胜方开球 / 轮流开球」设置，首页与局内同源；电脑可以真正先开球。
  修复电脑开球母球落袋（克隆台按最坏力度与角度偏差试打五个瞄点，只保留母球留台且停位离袋 ≥ 6R 的方案），
  修复九球开球不散堆（合法目标只有 1 号球，球堆识别误判成「没有球堆」，退化成安全球轻碰）。
- **规则完善（v1.19.0）**：中式黑 8 开球进黑 8 复位到脚点并保留球权，不再交换球权、不再判负。
- **性能与手感（v1.18.x）**：新增帧率上限（30/60/90/120/不限制）；阴影改为按需更新，
  静止时不重算；白球操作弹窗支持整体透明度调节，避免遮挡球台。
- **外观扩充（v1.9 ~ v1.18）**：二十多款球杆主题、七套 3D 场景（室内 / 沙滩 / 雪山 / 中式茶室 /
  细胞培养舱 / 种子胚囊 / 极简），三套界面主题覆盖全部二级页与局内 HUD。
- **分发（v1.15.0 起）**：APK 支持增量自动更新，只下载变化文件（通常 1~2 MB），
  壳版本不变时免重装；更新开关在设置里，可随时关闭。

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
    controller/rules/  规则实现（八球 / 九球 / 斯诺克 / 三库开伦）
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
