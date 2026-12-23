# taiqiu_offline 发布与质量门禁指南

本仓库**自包含**发布、履历、GitHub 同步三套技能与全部检查脚本，存放在 [`.codebuddy/skills/`](.codebuddy/skills/)。任意 agent clone 仓库后，无需知道本机私有路径即可完成一次完整发布。

## 目录约定

```
<repo>/
├── billiards-cn/               # 网页前端（dist/ 是唯一真相源）
├── billiards-apk/              # Android 原生壳与构建脚本
├── .codebuddy/skills/
│   ├── taiqiu-release/         # 一键发布 + 环境自检 / 打包 / 线上实测 / 清单门禁
│   ├── changelog-builder/      # 变更履历写入与格式硬门禁
│   └── taiqiu-github/          # GitHub 同步、Release 与门面核验
├── PUBLISH_RULES.md            # 发布铁律与历史事故台账
└── PUBLISHING.md               # 本指南
```

所有脚本从自身位置向上推导仓库根，兼容两种布局：clone 后源码直接在 `<repo>/billiards-cn`，或开发沙箱里源码在 `<repo>/dev/source/billiards-cn`。需要覆盖时用环境变量：`WEB_DIR`、`APK_DIR_OVERRIDE`、`ANDROID_SDK`、`HOST`、`SHARECODE`。

## 前置依赖

| 依赖 | 用途 | 备注 |
|---|---|---|
| Node 22 + `npm i`（在 `billiards-cn/`） | webpack、ESLint、Jest、tsx | `puppeteer-core` 需已安装 |
| JDK + Android SDK 34 | `build-apk.sh` | 默认 `<repo>/dev/sdk`，否则设 `ANDROID_SDK` |
| Chrome / Chromium | 启动冒烟门禁 | `/usr/bin/google-chrome` |
| `curl`、`python3`、`zip`/`unzip` | 投放、清单校验与打包 | |
| GitHub Token（仅推 GitHub 时） | `GITHUB_TOKEN` / `GH_TOKEN` / `gh auth login` | 本地令牌文件亦可 |

## 一键发布

```bash
# 1) 写好本版要点：每行「高亮小结：说明」，例如
cat > /tmp/body.txt <<'EOF'
修复终局 AI 空转：对手已无球时禁止贴球防守，改打进攻或推进杆。
EOF

# 2) 一键发布（自动 patch+1；大改则显式 --version=X.Y.0）
bash <repo>/.codebuddy/skills/taiqiu-release/scripts/publish.sh --body=/tmp/body.txt
```

脚本顺序：**环境自检 → 升号 → 写履历 → webpack 构建 → 履历格式门禁 → 启动冒烟门禁 → 生成 OTA 清单 → 构建 APK → 打 ZIP 与内容门禁 → 投放并下架旧包 → 同步下载链接 + 刷新清单 → 线上直链实测 → 清单全量一致性门禁**。任一门禁失败立即中止，不会把坏构建投放到线上。

> 含原生壳（Java）改动时须传 `MIN_SHELL=<新版本>`，引导旧壳应用内安装新版 APK。

## 质量门禁清单（可单独执行）

```bash
WEB=<repo>/billiards-cn          # 或 <repo>/dev/source/billiards-cn
SKILLS=<repo>/.codebuddy/skills

cd "$WEB"
npx tsc --noEmit                  # 类型检查
npm run lint                      # ESLint
npm test                          # 18 项单元测试
npm run harness                   # 5 项 AI / 网络 / 环境回归

node "$SKILLS/changelog-builder/scripts/verify-changelog.js" --dist="$WEB/dist" --since=1.14.0
node "$WEB/tools/publish/smoke-boot.js" --dist="$WEB/dist"     # 真实浏览器启动冒烟
python3 "$SKILLS/taiqiu-release/scripts/verify-release-zip.py" "$WEB/dist/release-vX.Y.Z.zip" X.Y.Z
bash "$SKILLS/taiqiu-release/scripts/verify-live.sh" X.Y.Z    # 线上直链
python3 "$SKILLS/taiqiu-release/scripts/check-manifest.py" X.Y.Z  # 清单全量一致性
```

**不可省略启动冒烟门禁**：`tsc`/`lint`/`jest`/`harness` 都是静态或单模块检查，拦不住入口执行顺序错误（v2.5.0 的 TDZ `ReferenceError` 曾使静态门禁全绿而线上 3D 完全不渲染）。冒烟门禁用真实 Chrome 打开刚构建的 `play.html`，断言无 `[boot] 初始化失败`、无 console/page 错误、3D renderer 与球就绪、canvas 非空且画面非纯色。

## 推 GitHub（按需）

patch 小版本默认不推；升 minor/major 或用户明确要求时执行：

```bash
python3 "$SKILLS/taiqiu-github/scripts/api_sync.py" --message "fix: 说明"
python3 "$SKILLS/taiqiu-github/scripts/verify.py" --version X.Y.Z --sample 30
```

`api_sync.py` 的受管范围包含 `billiards-cn/`、`billiards-apk/`、根级文档与 `.codebuddy/skills/`，一次一个 commit。不要把 APK/ZIP/签名密钥提交进仓库。

## 事故与红线

详见 [PUBLISH_RULES.md](PUBLISH_RULES.md) 与 `.codebuddy/skills/taiqiu-release/references/pitfalls.md`。核心红线：版本号三处同步、履历只用 changelog-builder、构建后必过启动冒烟、投放后必过清单全量一致性、旧包必须下架、下载链接版本号必须同步并刷新清单、原生壳改动带 `minShell`。
