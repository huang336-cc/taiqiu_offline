# 奥特曼的台球 · 构建指南（BUILDING）

> 本文件说明如何从 `release-vX.Y.Z.zip` 解压出的内容，在**新环境**（另一个会话 / 另一台机器）中
> 完整构建前端 + APK。压缩包内 SDK 组件齐全，但还需安装本页列出的运行时依赖。

---

## 一、压缩包内容

```
release-vX.Y.Z.zip
├── source/
│   ├── billiards-cn/          # 前端 TypeScript 源码（含 package.json / webpack.config.js / 完整 dist/）
│   └── billiards-apk/         # APK 构建工程（build-apk.sh + AndroidManifest + keystore）
├── sdk/                       # Android SDK（build-tools/34.0.0 + platforms/android-34）
├── billiards-cn-vX.Y.Z.apk    # 已构建签名的安装包
├── tools/publish/            # 发布脚本（node tools/publish/publish.js --dir <dist>）
├── ARCHITECTURE.md           # 架构说明（先读它）
├── RELEASE_NOTES.md
├── PUBLISH_RULES.md
└── published.html             # 发布中心着陆页
```

---

## 二、环境依赖（SDK 包不含，必须自行准备）

| 依赖 | 版本 | 用途 | 安装示例（Ubuntu/Debian） |
|------|------|------|--------------------------|
| **JDK** | 17 或 11 | javac / d8 / apksigner 运行 | `apt install openjdk-17-jdk-headless` |
| **libc++** | — | zipalign 运行（缺它会报 `libc++.so not found`） | `apt install libc++1` |
| **Node.js + npm** | 18+ | webpack 构建前端 | `apt install nodejs npm`（或 nvm 安装） |

> zipalign 若因缺 libc++ 无法运行，构建脚本已内置降级：`build-apk.sh` 会
> 自动使用 `pyzipalign.py`（纯 Python 对齐）替代，无需中断。

---

## 三、构建步骤

```bash
# 1) 解压
unzip release-vX.Y.Z.zip -d ./billiards

# 2) 构建前端（可选：release 包已内置完整 dist/，跳过本步可直接构建 APK；
#    仅在修改了 src/ 源码后需要重跑）
cd ./billiards/source/billiards-cn
npm install --no-audit --no-fund --ignore-scripts   # canvas 为可选原生依赖，跳过不影响
node_modules/.bin/webpack --config webpack.config.js
# ⇒ 成功标志：webpack compiled successfully，dist/index.js 生成

# 3) 构建 APK（依赖 dist/menu.html 解析版本号，dist 已内置，无需先构建前端）
export ANDROID_SDK=/absolute/path/to/billiards/sdk
cd ../billiards-apk
bash build-apk.sh
# ⇒ 成功标志：日志输出
#    [版本] 将 AndroidManifest 的 versionName/versionCode 同步为 X.Y.Z / 2608xxxx
#    并生成 billiards-cn-vX.Y.Z.apk（已对齐 + 已签名）

# 4) 验证 APK 版本号（可选）
unzip -l billiards-cn-vX.Y.Z.apk | grep AndroidManifest
```


---

## 四、发布到在线发布页

```bash
# 把构建好的 dist 发布为在线静态站点（输出稳定分享链接）
node tools/publish/publish.js --dir /绝对路径/source/billiards-cn/dist --language static
# ⇒ {"shareLink":"https://…app.workbuddy.link","verified":true} 即成功
```

> 发布前**必须**先按 `PUBLISH_RULES.md` 完成：① 版本号全链路迭代（含
> `dist/menu.html` 的 `__BILLIARDS_VERSION__`）② 三处变更履历 ③ 压缩包内容约束。
> 发布后在线页即出现最新版本入口（游戏 / APK / 发布包）。

---

## 五、常见问题

| 现象 | 原因 | 解决 |
|------|------|------|
| `zipalign: error while loading shared libraries: libc++.so` | 缺 libc++ | `apt install libc++1`，或忽略（脚本自动用 pyzipalign 降级） |
| `javac: command not found` | 缺 JDK | 安装 openjdk-17-jdk-headless |
| `aapt2: command not found` | ANDROID_SDK 未设置/指向错误 | `export ANDROID_SDK=<解压后 sdk 绝对路径>` |
| `webpack: command not found` | 未 npm install | 先 `npm install --no-audit --no-fund` |
| 产物 versionName 显示旧版本 | `dist/menu.html` 的 `__BILLIARDS_VERSION__` 未升号 | 按 `PUBLISH_RULES.md` 第一节修改后重构建 |

---

## 五、最低验证清单

```
[ ] JDK / libc++ / Node 就绪
[ ] webpack 构建成功（dist/index.js 存在）
[ ] build-apk.sh 日志出现「同步为 X.Y.Z / 2608xxxx」
[ ] 生成 billiards-cn-vX.Y.Z.apk 且 versionName 为最新
[ ] APK 可安装（adb install 或拷贝到手机安装）
```
