#!/usr/bin/env bash
# 打离线发布包：release-vX.Y.Z.zip（含 APK / 源码 / SDK / 文档）
# 用法：make-zip.sh [x.y.z]   省略则从 dist/menu.html 解析
set -euo pipefail

SKILL_DIR="$(cd "$(dirname "$0")/.." && pwd)"
source "$SKILL_DIR/scripts/env.sh"
ROOT="$REPO_ROOT"
VERSION="${1:-}"

if [ -z "$VERSION" ]; then
  VERSION=$(grep -oE '__BILLIARDS_VERSION__ = "[^"]+"' "$DIST/menu.html" | head -1 \
            | sed -E 's/.*"([^-"]+).*/\1/')
fi
[ -n "$VERSION" ] || { echo "解析版本号失败" >&2; exit 1; }

APK="$APK_DIR/billiards-cn-v${VERSION}.apk"
[ -f "$APK" ] || { echo "缺少 APK：$APK（先跑 build-apk.sh）" >&2; exit 1; }

WORK="/tmp/rel${VERSION//./}"
STAGE="$WORK/rel${VERSION//./}"
OUT="$DIST/release-v${VERSION}.zip"

echo "[1/6] 准备目录 $STAGE"
rm -rf "$WORK"; mkdir -p "$STAGE"
cd "$STAGE"

echo "[2/6] 复制文档与产物"
for f in RELEASE_NOTES.md PUBLISH_RULES.md BUILDING.md README.md ARCHITECTURE.md published.html; do
  [ -f "$ROOT/$f" ] && cp "$ROOT/$f" . || true
done
cp "$APK" .
# v1.18.18：SDK（build-tools + android.jar 约 41MB）默认不再塞进发布包——它随时可从
# Android 官方下载，且真正要离线重建的开发者本机已有。需要完整离线包时：
#   WITH_SDK=1 bash make-zip.sh 1.18.18
if [ "${WITH_SDK:-0}" = "1" ]; then
  cp -a "$ANDROID_SDK" ./sdk
  echo "  · 已包含 SDK（离线重建模式）"
else
  echo "  · 跳过 SDK（需要时用 --with-sdk）"
fi

echo "[3/6] 复制源码"
mkdir -p source
if command -v rsync >/dev/null; then
  # 直接排除依赖与产物，比「先全拷再删」省 1–2 分钟
  rsync -a --exclude node_modules --exclude __pycache__ \
        --exclude '*.apk' --exclude '*.zip' --exclude '*.idsig' \
        --exclude 'core.*' --exclude '_backup' --exclude '/build' \
        "$APK_DIR"/ source/billiards-apk/
  rsync -a --exclude node_modules --exclude __pycache__ \
        --exclude '*.apk' --exclude '*.zip' \
        --exclude 'core.*' --exclude '_backup' --exclude '/build' \
        "$WEB"/ source/billiards-cn/
else
  cp -a "$APK_DIR" source/
  cp -a "$WEB" source/
fi
# 中间产物与依赖不进包
rm -rf source/billiards-apk/{obj,compiled,apk_content,assets,lib}
find source -maxdepth 3 -name "*.apk" -delete 2>/dev/null || true
find source -maxdepth 3 -name "*.zip" -delete 2>/dev/null || true
rm -rf source/billiards-cn/node_modules
# 崩溃转储体积极大（单个 300MB+）且无分发价值，兜底再清一遍
rm -f source/billiards-cn/core.* 2>/dev/null || true
find source -name __pycache__ -type d -exec rm -rf {} + 2>/dev/null || true

# 兜底清理：即使上面 rsync 分支漏排（如沙箱无 rsync 走 cp -a），也在这里统一扫一遍。
# v2.0.18 事故就是 rsync 缺失 → cp -a 全拷 → 196 个 .idsig + 114 个 _backup 进包，ZIP 涨到 93MB。
rm -f source/billiards-cn/core.[0-9]* 2>/dev/null || true
find source -name '*.idsig' -delete 2>/dev/null || true
find source -type d \( -name '_backup' -o -name '__pycache__' -o -name 'node_modules' \) -prune -exec rm -rf {} + 2>/dev/null || true
rm -rf source/billiards-cn/docs/backup source/billiards-cn/docs/backup-v1110 source/billiards-cn/docs/legacy 2>/dev/null || true
rm -rf source/billiards-apk/{obj,compiled,apk_content,lib} 2>/dev/null || true

echo "[4/6] 压缩（约 40MB，1–3 分钟）"
rm -f "$OUT"
zip -qr -1 "$OUT" .

echo "[5/6] 内容门禁（不缺文件 / 不塞垃圾 / 体积上限）"
SKILL="$(cd "$(dirname "$0")/.." && pwd)"
python3 "$SKILL/scripts/verify-release-zip.py" "$OUT" "$VERSION" || {
  echo
  echo "发布包门禁失败：ZIP 已生成但不可发布。检查上面的缺失/垃圾项，修好后重跑 make-zip.sh。" >&2
  rm -f "$OUT"
  exit 1
}

echo "[6/6] 完成"
ls -lh "$OUT" | awk '{print "  " $9 "  " $5}'
echo "  内含 APK：$(basename "$APK")"
echo "  文件数：$(find . -type f | wc -l)"
