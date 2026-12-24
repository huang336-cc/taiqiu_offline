#!/usr/bin/env bash
# 一键发布：升号 → 文案 → 构建 → 清单 → APK → ZIP → 投放 → 线上实测
#
# 两条通道：在线站点（dist 直出）+ OTA 自动更新（update.json）
# GitHub 已停用，本脚本不会推送 Release、不会提交源码树。
#
# 用法：
#   publish.sh --body=/tmp/body.html                 # 自动 patch+1
#   publish.sh --version=1.16.0 --body=/tmp/body.html
#   publish.sh --version=1.16.0 --skip-preflight     # 已确认环境，跳过自检
#
# 注意：--body 是必填（发布文案），除非明确只发构建产物。
set -euo pipefail

SKILL="$(cd "$(dirname "$0")/.." && pwd)"
source "$SKILL/scripts/env.sh"

VER=""; BODY=""; SKIP_PRE=0
# 本次是否要求最低壳版本（如 Java 侧逻辑变更、旧壳无法实现新行为时传）
MIN_SHELL="${MIN_SHELL:-}"
for a in "$@"; do
  case "$a" in
    --version=*) VER="${a#*=}" ;;
    --body=*)    BODY="${a#*=}" ;;
    --skip-preflight) SKIP_PRE=1 ;;
    --github)
      echo "! --github 已停用：本技能只发在线站点与 OTA，不推 GitHub。" >&2
      ;;
    *) echo "未知参数：$a" >&2; exit 1 ;;
  esac
done

step() { printf "\n\033[1m=== %s ===\033[0m\n" "$1"; }

if [ "$SKIP_PRE" = "0" ]; then
  step "0/8 环境自检"
  bash "$SKILL/scripts/preflight.sh" || {
    echo
    echo "自检未通过，先修复再发布。" >&2
    exit 1
  }
fi

step "1/8 版本号"
if [ -z "$VER" ]; then
  out=$(bash "$SKILL/scripts/bump-version.sh")
  echo "$out"
  # sync-assets.js 的缓存同步日志会先于「版本：」行输出，需从版本行精确提取
  VER=$(printf "%s" "$out" | grep '^版本：' | grep -oE '→[[:space:]]+[0-9]+\.[0-9]+\.[0-9]+' | head -1 | grep -oE '[0-9]+\.[0-9]+\.[0-9]+')
else
  bash "$SKILL/scripts/bump-version.sh" "$VER"
fi
[ -n "$VER" ] || { echo "版本号解析失败" >&2; exit 1; }

if [ -n "$BODY" ]; then
  step "2/8 写入发布文案（changelog-builder 强制列表格式）"
  [ -f "$BODY" ] || { echo "找不到文案文件：$BODY" >&2; exit 1; }
  node "$CHANGELOG_SKILL/scripts/add-changelog.js" --version="$VER" --body="$BODY" || {
    echo "写入变更履历失败，禁止发布。" >&2; exit 1;
  }
else
  step "2/8 发布文案"
  echo "  未提供 --body，跳过（发布页与履历不会出现本版说明）"
fi

step "3/8 构建前端"
cd "$WEB"
npm run build 2>&1 | tail -12
echo "  编译期构建戳：$(node -e 'const fs=require("fs");try{console.log(JSON.parse(fs.readFileSync("dist/version.json","utf8")).version)}catch(e){console.log("缺失")}')"

# 硬门禁：变更履历格式校验（裸 <p> / 嵌套 <p> 一律禁止发布）
step "3.5/8 变更履历格式门禁"
node "$CHANGELOG_SKILL/scripts/verify-changelog.js" --dist="$DIST" --since=1.14.0 || {
  echo "变更履历格式校验失败，禁止发布。请用 changelog-builder 修复。" >&2; exit 1;
}

# 启动冒烟门禁：真实 Chrome 打开刚构建的 play.html，断言无 [boot] 初始化失败、
# canvas 存在且 3D 画面非空。v2.5.0 的 TDZ ReferenceError 让静态门禁全绿但线上
# 3D 完全不渲染，这道门禁用于在投放前拦住同类运行时事故。
step "3.6/8 启动冒烟门禁"
node "$WEB/tools/publish/smoke-boot.js" --dist="$DIST" || {
  echo "启动冒烟门禁失败：3D 启动或渲染异常，禁止发布。" >&2; exit 1;
}

step "4/8 生成 OTA 清单"
cp dist/update.json /tmp/update-prev.json 2>/dev/null || true
node tools/publish/make-ota.js --prev=/tmp/update-prev.json ${MIN_SHELL:+--min-shell=$MIN_SHELL} | tail -14

step "5/8 构建 APK"
cd "$APK_DIR"
ANDROID_SDK="$ANDROID_SDK" ./build-apk.sh 2>&1 | tail -18

step "6/8 打发布包"
set -o pipefail
bash "$SKILL/scripts/make-zip.sh" "$VER" 2>&1 | tail -12
set +o pipefail

# 发布包内容独立门禁（双保险）：make-zip.sh 内已校验一次，这里对最终投放包再验一遍，
# 防止绕过 make-zip.sh 手动打包、或 tail 掩盖了内部 exit 码时把虚胖/缺文件包发出去。
python3 "$SKILL/scripts/verify-release-zip.py" "$DIST/release-v${VER}.zip" "$VER" || {
  echo
  echo "发布包内容门禁失败：禁止发布。" >&2
  exit 1
}

step "7/8 投放并下架旧包"
cd "$DIST"
cp "$APK_DIR/billiards-cn-v${VER}.apk" .
old=$(ls billiards-cn-v*.apk 2>/dev/null | grep -v "v${VER}.apk" || true)
for f in $old; do
  base="${f%.apk}"
  oldver="${base#billiards-cn-v}"
  echo "  下架 $f 与 release-v${oldver}.zip"
  rm -f "$f" "release-v${oldver}.zip"
done
ls -1 billiards-cn-v*.apk release-v*.zip 2>/dev/null | sed 's/^/  /'

# 关键：下架旧包后必须同步发布页里的下载链接版本号，否则页面仍指向已删除的旧 APK/ZIP → 404
node "$SKILL/scripts/sync-download-links.js" --version="$VER"

# 发布页结构门禁：多一个 </div> 就会把 .wrap 提前关掉，几十张卡片被浏览器提到 body 下，
# 页面横向铺开几千像素、屏幕全黑（2026-11-27 线上事故）。结构不对直接中止发布。
node "$WEB/tools/publish/check-index-dom.js" --file="$DIST/index.html"

# 页面链接改动后，必须刷新 OTA 清单的文件哈希，否则线上文件与 update.json 校验不一致
cd "$WEB"
node tools/publish/make-ota.js --prev=/tmp/update-prev.json ${MIN_SHELL:+--min-shell=$MIN_SHELL} | tail -8
cd "$DIST"

step "8/8 线上实测"
bash "$SKILL/scripts/verify-live.sh" "$VER"

# 发布后门禁：OTA 清单全量一致性（清单条目 ↔ 本地/线上文件）。
# verify-live.sh 只抽样 3 个文件，抓不到"清单多一条幽灵记录"这类事故
# （v1.23.40 的 _scoretest.html 导致客户端 HTTP 404）。此处全量校验，失败即中止。
step "8.5/8 清单全量一致性门禁"
python3 "$SKILL/scripts/check-manifest.py" "$VER" || {
  echo
  echo "清单全量一致性校验失败，禁止视为发布成功！" >&2
  exit 1
}

echo
echo "----------------------------------------"
echo "v${VER} 已发布：在线站点 + OTA 自动更新。"
echo "线上：$SITE_URL"
echo "已装 App 下次启动自动更新，无需重新下载安装包。"
