#!/usr/bin/env bash
# 统一升版本号：语义版本 + 构建戳（同日递增），同时改写两处载体
# 用法：bump-version.sh [x.y.z]   省略则 patch +1
set -euo pipefail

SKILL_DIR="$(cd "$(dirname "$0")/.." && pwd)"
source "$SKILL_DIR/scripts/env.sh"
TS_FILE="$WEB/src/utils/version.ts"
MENU="$WEB/dist/menu.html"

[ -f "$MENU" ] || { echo "缺少 $MENU" >&2; exit 1; }
[ -f "$TS_FILE" ] || { echo "缺少 $TS_FILE" >&2; exit 1; }

CUR_FULL=$(grep -oE '__BILLIARDS_VERSION__ = "[^"]+"' "$MENU" | head -1 | sed -E 's/.*"([^"]+)".*/\1/')
CUR_VER="${CUR_FULL%%-*}"
CUR_TS=$(grep -oE "VERSION = '[^']+'" "$TS_FILE" | head -1 | sed -E "s/.*'([^']+)'.*/\1/")

if [ $# -ge 1 ]; then
  NEW_VER="$1"
else
  major=$(echo "$CUR_VER" | cut -d. -f1)
  minor=$(echo "$CUR_VER" | cut -d. -f2)
  patch=$(echo "$CUR_VER" | cut -d. -f3)
  NEW_VER="$major.$minor.$((patch + 1))"
fi

if ! echo "$NEW_VER" | grep -qE '^[0-9]+\.[0-9]+\.[0-9]+$'; then
  echo "版本号必须形如 1.15.1，收到：$NEW_VER" >&2
  exit 1
fi

# 构建戳：YYMMDD.NN，同一天则序号递增
TODAY=$(date +%y%m%d)
if [ "${CUR_TS%%.*}" = "$TODAY" ]; then
  seq=$((10#${CUR_TS##*.} + 1))
else
  seq=1
fi
NEW_TS=$(printf "%s.%02d" "$TODAY" "$seq")
TS_NODOT="${NEW_TS//./}"

# 1) version.ts
python3 - "$TS_FILE" "$NEW_TS" <<'PY'
import re, sys
p, ts = sys.argv[1], sys.argv[2]
s = open(p, encoding="utf-8").read()
s2, n = re.subn(r"VERSION = '[^']+'", f"VERSION = '{ts}'", s, count=1)
if n != 1:
    sys.exit("version.ts 里找不到 VERSION = '...'")
open(p, "w", encoding="utf-8").write(s2)
PY

# 2) menu.html
python3 - "$MENU" "$NEW_VER" "$TS_NODOT" <<'PY'
import re, sys
p, ver, ts = sys.argv[1], sys.argv[2], sys.argv[3]
s = open(p, encoding="utf-8").read()
s2, n = re.subn(r'__BILLIARDS_VERSION__ = "[^"]+"',
                f'__BILLIARDS_VERSION__ = "{ver}-{ts}"', s, count=1)
if n != 1:
    sys.exit("menu.html 里找不到 __BILLIARDS_VERSION__")
open(p, "w", encoding="utf-8").write(s2)
PY

# 3) package.json（v2.4.7：让仓库元数据版本与发布版本保持一致）
PKG="$WEB/package.json"
if [ -f "$PKG" ]; then
  node - "$PKG" "$NEW_VER" <<'JS'
const fs = require("node:fs")
const [p, ver] = process.argv.slice(2)
const j = JSON.parse(fs.readFileSync(p, "utf8"))
j.version = ver
fs.writeFileSync(p, JSON.stringify(j, null, 2) + "\n")
JS
fi

# 4) dist/*.html 资源缓存参数（v2.4.7：与 webpack 插件共用同一工具，单独升号也保持一致）
node "$WEB/tools/publish/sync-assets.js" --dist="$WEB/dist"

echo "版本：$CUR_VER ($CUR_TS)  →  $NEW_VER ($NEW_TS)"
echo "  $TS_FILE"
echo "  $MENU"
echo "  $PKG"
echo
echo "APK versionName=$NEW_VER，versionCode 由 build-apk.sh 按 version-code.txt 单调递增"
