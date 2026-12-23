#!/usr/bin/env bash
# 发布前环境自检 —— 任何一项 ✗ 都不要继续发布
set -uo pipefail

SKILL_DIR="$(cd "$(dirname "$0")/.." && pwd)"
source "$SKILL_DIR/scripts/env.sh"
SDK="$ANDROID_SDK"

pass=0; fail=0
ok()   { printf "  \033[32m✓\033[0m %s\n" "$1"; pass=$((pass+1)); }
bad()  { printf "  \033[31m✗\033[0m %s\n" "$1"; fail=$((fail+1)); }
note() { printf "  \033[33m!\033[0m %s\n" "$1"; }

echo "=== 1. 前端工程 ==="
[ -d "$WEB/dist" ] && ok "dist 存在（$(du -sh "$WEB/dist" | cut -f1)）" \
  || bad "dist 不存在：$WEB/dist"
[ -f "$WEB/dist/menu.html" ] && ok "menu.html" || bad "menu.html 缺失"
[ -f "$WEB/dist/index.js" ]  && ok "index.js（$(du -h "$WEB/dist/index.js" | cut -f1)）" || bad "index.js 缺失"
[ -f "$WEB/tools/publish/make-ota.js" ] && ok "make-ota.js" || bad "make-ota.js 缺失"

echo "=== 2. 工具链 ==="
command -v node >/dev/null && ok "node $(node -v)" || bad "node 未安装"
command -v npx  >/dev/null && ok "npx" || bad "npx 未安装"
[ -d "$WEB/node_modules/webpack" ] && ok "webpack 已装" || bad "webpack 未安装（cd $WEB && npm i）"

echo "=== 3. Android ==="
[ -d "$SDK/build-tools/34.0.0" ] && ok "build-tools/34.0.0" || bad "缺 $SDK/build-tools/34.0.0"
[ -f "$SDK/platforms/android-34/android.jar" ] && ok "platforms/android-34" || bad "缺 android-34/android.jar"
command -v java >/dev/null && ok "$(java -version 2>&1 | head -1)" || bad "JDK 未安装"
[ -x "$APK_DIR/build-apk.sh" ] && ok "build-apk.sh 可执行" || bad "build-apk.sh 不可执行"

echo "=== 4. 版本号载体 ==="
V_TS=$(grep -oE "VERSION = '[^']+'" "$WEB/src/utils/version.ts" 2>/dev/null | sed -E "s/.*'([^']+)'.*/\1/")
V_MENU=$(grep -oE '__BILLIARDS_VERSION__ = "[^"]+"' "$WEB/dist/menu.html" 2>/dev/null | sed -E 's/.*"([^"]+)".*/\1/')
[ -n "$V_TS" ]   && ok "version.ts = $V_TS"   || bad "读不到 version.ts 的 VERSION"
[ -n "$V_MENU" ] && ok "menu.html = $V_MENU" || bad "读不到 __BILLIARDS_VERSION__"
if [ -n "$V_TS" ] && [ -n "$V_MENU" ]; then
  [ "${V_MENU##*-}" = "${V_TS//./}" ] && ok "两处构建戳一致" || note "两处戳不一致（menu=$V_MENU / ts=$V_TS），bump 后确认"
fi

echo "=== 5. 在线网关 ==="
code=$(curl -sS -o /dev/null -w "%{http_code}" "$HOST/?sharecode=$SC" --max-time 25 2>/dev/null)
[ "$code" = "200" ] && ok "站点可达 ($code)" || bad "站点不可达 (HTTP ${code:-timeout})"
code=$(curl -sS -o /dev/null -w "%{http_code}" "$HOST/update.json?sharecode=$SC" --max-time 25 2>/dev/null)
[ "$code" = "200" ] && ok "update.json 可达" || bad "update.json 不可达 (HTTP ${code:-timeout})"

echo "=== 6. 磁盘 ==="
avail=$(df -m "$REPO_ROOT" | awk 'NR==2{print $4}')
[ "$avail" -gt 800 ] && ok "可用 ${avail}MB" || bad "可用空间仅 ${avail}MB，打包可能失败"

echo
echo "----------------------------------------"
printf "通过 %d 项，失败 %d 项\n" "$pass" "$fail"
if [ "$fail" -gt 0 ]; then
  echo "存在阻塞项，先修复再发布。" >&2
  exit 1
fi
echo "环境就绪。"
