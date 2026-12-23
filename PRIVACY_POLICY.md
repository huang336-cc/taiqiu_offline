# taiqiu_offline 隐私政策

**适用项目**：`taiqiu_offline`（Android APK 与网页版 `billiards-cn/dist`）
**对应版本**：v2.4.10
**生效日期**：2026 年 12 月 23 日
**源码仓库**：[huang336-cc/taiqiu_offline](https://github.com/huang336-cc/taiqiu_offline)

`taiqiu_offline` 是一款**单机优先、离线可玩**的台球游戏。我们不收集个人信息，不上传对局或设备数据，不设账号体系，也不接入任何广告或统计 SDK。本政策逐项说明应用实际申请的权限、可能发生的网络访问，以及数据保存在设备本地的方式，均可对照[开源源码](https://github.com/huang336-cc/taiqiu_offline)核查。

---

## 一、我们不收集的信息

- 无账号、无注册登录，不收集姓名、手机号、邮箱等身份信息
- 不获取精确位置、通讯录、通话记录、短信、相册、相机或麦克风内容
- 不读取 IMEI、设备序列号、MAC 地址、广告标识符（AAID）等唯一设备标识
- 不做行为埋点、使用时长统计、崩溃上报或任何遥测上报
- 不向任何服务器上传对局记录、比分、回放、球台布局或用户设置

单机游玩全程不产生网络请求；开启飞行模式仍可完整游玩全部单机玩法与本地 AI。

---

## 二、权限说明

`AndroidManifest.xml` 仅声明以下两个权限，不含存储、位置、电话、相机等任何其他权限：

| 权限 | 用途 | 授权方式 | 关闭后的影响 |
|---|---|---|---|
| `android.permission.INTERNET` | ① **局域网对战**：应用进程内监听 TCP 端口（默认 24816）并连接同一局域网内对方手机，纯本机直连，不经过任何中继或外部服务器；② **可选增量更新（OTA）**：向本项目发布站点拉取公开更新清单与差量文件 | 安装时自动授予 | 关闭自动更新后，除用户主动发起的局域网对战外，应用不建立任何对外连接；单机游玩不受影响 |
| `android.permission.REQUEST_INSTALL_PACKAGES` | 仅当需要覆盖安装新版 APK 时，应用内下载安装包并调起系统安装器 | 安装时自动授予的普通权限，**不是运行时权限**；实际安装还需用户在系统设置中为本应用开启「安装未知应用」 | 无法在应用内完成壳升级，可改为手动安装 Release 附件中的 APK |

其他安全边界：

- `android:allowBackup="false"`：不通过系统备份通道上传应用私有数据
- 安装包共享组件 `ApkProvider` 声明 `android:exported="false"`，仅以临时授权把待安装文件交给系统安装器，其他应用无法主动读取
- WebView 禁用 `file://` 访问及跨源文件读取（`setAllowFileAccess(false)`、`setAllowFileAccessFromFileURLs(false)`、`setAllowUniversalAccessFromFileURLs(false)`），混合内容策略为 `MIXED_CONTENT_NEVER_ALLOW`

---

## 三、网络访问与外部链接

应用内的全部界面、3D 模型、物理引擎、音效与 AI 均打包在 APK（或网页版 `dist/`）中。安卓壳使用虚拟域名 `http://billiards.local/`，由 `shouldInterceptRequest` 从本地 assets 直接读取资源，**拦截其他所有 http/https 子资源请求**，运行时不加载任何外链资源（包括外部字体与 CDN）。

除局域网对战外，可能发生的对外通信只有以下两类，且均由用户控制：

### 1. 可选增量更新（OTA）

- 访问地址：`https://a7b9dc0cd0da80587.app.workbuddy.host/update.json` 及其同域差量文件
- 请求仅携带固定公开分享码 `sharecode=I67DJCFW6E`、防缓存时间戳 `t`、`User-Agent: BilliardsCN-OTA/1` 及标准缓存控制头；**不包含任何设备标识、账号或个人数据**，分享码仅用于标识公开资源站点，不用于识别用户
- 下载完成后使用 RSA-SHA256 清单签名、SHA-256 / SHA-1 文件校验，安装 APK 时另校验 `apk.sha256`，校验通过才写入应用私有目录并生效
- 默认开启、最小检查间隔 10 分钟；可在**设置 → 更新检查**中关闭，关闭后进程内不再发起任何网络请求

### 2. 用户主动打开的外部链接

设置页中的「在线完整变更履历」、GitHub 项目主页、上游项目页与 Release 页等链接，需由用户主动点击，通过系统浏览器打开（`ACTION_VIEW`）。应用本身不读取这些页面的内容，也不获取浏览器中的 Cookie 或浏览数据；浏览器访问相应站点时，适用该站点自身的隐私政策。

### 3. 局域网对战

仅在用户主动建房或加入时启用，通信范围限于同一局域网的两台设备，传输内容为玩家主动操作产生的对局消息（如球杆参数、击球与比分同步）。不经过云端服务器，退出对战或关闭应用即断开连接；对端设备仅能看到本次对战所需的游戏数据。

---

## 四、保存在设备本地的数据

所有数据仅保存在本机应用私有目录或浏览器本地存储中，默认**不上传、不与其他设备同步**：

| 存储位置 | 具体内容 | 用途 |
|---|---|---|
| `SharedPreferences`（`ota_prefs`） | 自动更新开关、上次检查时间、跳过版本、已见壳版本、渲染进程异常记录 | 控制 OTA 检查频率与异常回退 |
| `SharedPreferences`（安装器配置） | 安装等待状态、待安装 APK 路径与校验值 | 覆盖安装后清理临时安装包并校验收尾 |
| `localStorage` | `billiards_cn_settings_v1`（主题、画质、帧率、音效、辅助线等设置）、`billiards_cn_seenGuide_v1`、`cue3dHintShown`、`billiards_cn_series_v1`（系列赛比分）、`billiards_cn_breakorder_v1`（开球顺序）、`billiards_cn_layouts_v1`（自定义球位）、`billiards_cn_training_v1`（训练辅助设置）、`billiards_cn_replay_marks_v1`（回放标记） | 记忆用户偏好与本地游戏进度 |
| `sessionStorage` | `bcr:` 前缀的压缩回放交接数据 | 仅在当前浏览器会话内传递回放数据，关闭或清理即消失 |
| `IndexedDB`（`billiards_replays`） | 回放交接记录 | 回放数据较大时在本机临时暂存，仅用于本机播放 |
| 应用私有 `files/ota/` | 差量更新文件、版本指针与已下载的 APK | 增量更新生效与回滚，仅应用自身可读写 |
| 系统「下载」目录 / 剪贴板 | 用户主动导出的回放、对局文本或链接 | 完全由用户主动触发，可自行删除或清理 |

在安卓系统「设置 → 应用 → 存储 → 清除数据」中可一次性删除上述全部应用私有数据与本地偏好；清除后游戏以初始设置重新启动，不影响已安装版本本身。

---

## 五、第三方组件

应用打包了 three.js、JSONCrush、interact.js 等开源前端库及随包分发的音效素材，均为本地依赖，运行时不发起回调或数据上报。各组件版本、协议与素材署名见仓库根目录的[开源声明.md](开源声明.md)。

---

## 六、儿童隐私

本应用不面向儿童设计，也不针对儿童开展任何数据收集；由于应用本身不收集任何个人信息，不会形成儿童个人数据。建议未成年人在监护人指导下使用设备与网络功能。

---

## 七、政策更新与联系

若本政策随功能变更而调整，将在仓库根目录本文档中更新并修改「生效日期」，同时可在[在线完整变更履历](https://a7b9dc0cd0da80587.app.workbuddy.host/changelog.html?sharecode=I67DJCFW6E)中查阅版本记录。对隐私或权限有疑问，欢迎通过[GitHub Issues](https://github.com/huang336-cc/taiqiu_offline/issues)反馈。
