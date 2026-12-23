#!/usr/bin/env bash
# 线上直链实测：新版本必须 200 且字节一致，上一版必须 404
# 用法：verify-live.sh X.Y.Z
set -uo pipefail

SKILL_DIR="$(cd "$(dirname "$0")/.." && pwd)"
source "$SKILL_DIR/scripts/env.sh"
VER="${1:-}"
[ -n "$VER" ] || { echo "用法：verify-live.sh X.Y.Z" >&2; exit 1; }

pass=0; fail=0
ok()  { printf "  \033[32m✓\033[0m %-46s %s\n" "$1" "$2"; pass=$((pass+1)); }
bad() { printf "  \033[31m✗\033[0m %-46s %s\n" "$1" "$2"; fail=$((fail+1)); }

# HEAD 探测：返回 "code len"
probe() {
  local p="$1" hdr code len
  hdr=$(curl -sSI "$HOST/$p?sharecode=$SC" --max-time 30 2>/dev/null)
  code=$(printf "%s" "$hdr" | head -1 | awk '{print $2}')
  len=$(printf "%s" "$hdr" | tr -d '\r' | awk 'tolower($1)=="content-length:"{print $2}' | tail -1)
  if [ -z "${len:-}" ]; then
    local cr
    cr=$(curl -sS -r 0-0 -D - -o /dev/null "$HOST/$p?sharecode=$SC" --max-time 30 2>/dev/null \
         | tr -d '\r' | awk 'tolower($1)=="content-range:"{print $2}' | tail -1)
    len="${cr##*/}"
  fi
  printf "%s %s" "${code:-000}" "${len:-0}"
}

echo "=== A. 站点基础 ==="
read -r c l <<<"$(probe "")"
[ "$c" = "200" ] && ok "首页" "HTTP $c" || bad "首页" "HTTP $c"

read -r c l <<<"$(probe "menu.html")"
[ "$c" = "200" ] && ok "menu.html" "HTTP $c" || bad "menu.html" "HTTP $c"
body=$(curl -sS "$HOST/menu.html?sharecode=$SC" --max-time 30 2>/dev/null)
v=$(printf "%s" "$body" | grep -oE '__BILLIARDS_VERSION__ = "[^"]+"' | head -1 | sed -E 's/.*"([^"]+)".*/\1/')
case "$v" in
  "$VER"-*) ok "menu.html 版本" "$v" ;;
  *)        bad "menu.html 版本" "拿到 ${v:-空}，期望 $VER-*" ;;
esac

read -r c l <<<"$(probe "play.html")"
[ "$c" = "200" ] && ok "play.html" "HTTP $c" || bad "play.html" "HTTP $c"

# 首页下载链接必须指向当前版本：用户实际点击的是这里，不是脚本写死的文件名
home=$(curl -sS "$HOST/?sharecode=$SC" --max-time 30 2>/dev/null)
apkref=$(printf "%s" "$home" | grep -oE 'href="billiards-cn-v[0-9]+\.[0-9]+\.[0-9]+\.apk"' | head -1 | grep -oE 'v[0-9]+\.[0-9]+\.[0-9]+' | tr -d 'v')
zipref=$(printf "%s" "$home" | grep -oE 'href="release-v[0-9]+\.[0-9]+\.[0-9]+\.zip"' | head -1 | grep -oE 'v[0-9]+\.[0-9]+\.[0-9]+' | tr -d 'v')
if [ "$apkref" = "$VER" ] && [ "$zipref" = "$VER" ]; then
  ok "首页下载链接版本" "APK/ZIP 均指向 v$VER"
else
  bad "首页下载链接版本" "APK→${apkref:-空} ZIP→${zipref:-空}，期望 v$VER"
fi

echo "=== B. OTA 清单 ==="
read -r c l <<<"$(probe "update.json")"
[ "$c" = "200" ] && ok "update.json" "HTTP $c / ${l}B" || bad "update.json" "HTTP $c"
tmpj=$(mktemp)
curl -sS "$HOST/update.json?sharecode=$SC" -o "$tmpj" --max-time 30 2>/dev/null
read -r mver mcount < <(python3 - "$tmpj" <<'PY'
import json, sys
d = json.load(open(sys.argv[1], encoding="utf-8"))
print(d.get("version", "?"), len(d.get("files", {})))
PY
)
[ "$mver" = "$VER" ] && ok "清单版本" "$mver / $mcount 文件" \
  || bad "清单版本" "线上 $mver，期望 $VER"

read -r c l <<<"$(probe "ota-base.json")"
[ "$c" = "200" ] && ok "ota-base.json" "HTTP $c / ${l}B" || bad "ota-base.json" "HTTP $c"

# v1.23.2：需要重装壳的客户端直接按清单里的 apk 信息下载安装包。
# 清单缺失 / 文件名或 SHA-1 与本地不一致，都会让应用内安装失败，必须校验。
read -r apkname apksha apksize < <(python3 - "$tmpj" <<'PY'
import json, sys
d = json.load(open(sys.argv[1], encoding="utf-8"))
a = d.get("apk") or {}
print(a.get("name", "-"), a.get("sha1", "-"), a.get("size", 0))
PY
)
if [ "$apkname" != "-" ]; then
  apk_local="$DIST/$apkname"
  if [ -f "$apk_local" ]; then
    lsha=$(sha1sum "$apk_local" | awk '{print $1}')
    lsz=$(stat -c %s "$apk_local")
    if [ "$lsha" = "$apksha" ] && [ "$lsz" = "$apksize" ]; then
      ok "清单 APK 元数据" "$apkname / ${lsz}B"
    else
      bad "清单 APK 元数据" "SHA/大小与本地不符（本地 ${lsha:0:10}…/${lsz}B）"
    fi
  else
    bad "清单 APK 元数据" "本地不存在 $apk_local"
  fi
else
  bad "清单 APK 元数据" "update.json 缺 apk 字段（旧壳无法应用内安装）"
fi

echo "=== C. 安装包与发布包 ==="
apk="$DIST/billiards-cn-v${VER}.apk"
if [ -f "$apk" ]; then
  local_sz=$(stat -c %s "$apk")
  read -r c l <<<"$(probe "billiards-cn-v${VER}.apk")"
  if [ "$c" = "200" ] && [ "$l" = "$local_sz" ]; then
    ok "APK v$VER" "HTTP 200 / $l B（与本地一致）"
  else
    bad "APK v$VER" "HTTP $c / ${l}B，本地 $local_sz B"
  fi
else
  bad "APK v$VER" "本地不存在 $apk"
fi

zip="$DIST/release-v${VER}.zip"
if [ -f "$zip" ]; then
  local_sz=$(stat -c %s "$zip")
  read -r c l <<<"$(probe "release-v${VER}.zip")"
  if [ "$c" = "200" ] && [ "$l" = "$local_sz" ]; then
    ok "ZIP v$VER" "HTTP 200 / $l B（与本地一致）"
  else
    bad "ZIP v$VER" "HTTP $c / ${l}B，本地 $local_sz B"
  fi
else
  bad "ZIP v$VER" "本地不存在 $zip"
fi

echo "=== D. 旧包必须下架 ==="
# 优先按版本号推上一版（发布流程每次 patch+1）。旧实现是从 /workspace 里翻历史
# apk —— 那里常年只有更早的包，于是 v1.15.4 发布时会把「上一版」错报成 v1.14.3，
# 明明是 404 也看不出真正该查的是 v1.15.3。
prev=$(awk -F. -v v="$VER" 'BEGIN{split(v,a,"."); if (a[3]+0>0) printf "%d.%d.%d", a[1],a[2],a[3]-1}')
if [ -z "$prev" ]; then
  prev=$(ls "$REPO_ROOT"/billiards-cn-v*.apk 2>/dev/null | sed -E 's/.*v([0-9]+\.[0-9]+\.[0-9]+)\.apk/\1 &/' \
         | sort -V | awk -v cur="$VER" '$1 != cur {last=$1} END{print last}')
fi
if [ -n "$prev" ]; then
  read -r c l <<<"$(probe "billiards-cn-v${prev}.apk")"
  [ "$c" = "404" ] && ok "上一版 APK v$prev 已下架" "HTTP 404" || bad "上一版 APK v$prev" "HTTP $c（应为 404）"
  read -r c l <<<"$(probe "release-v${prev}.zip")"
  [ "$c" = "404" ] && ok "上一版 ZIP v$prev 已下架" "HTTP 404" || bad "上一版 ZIP v$prev" "HTTP $c（应为 404）"
else
  ok "旧包检查" "无历史包可对比，跳过"
fi

echo "=== E. 抽样校验 SHA-1 ==="
mapfile -t samples < <(python3 - "$tmpj" <<'PY'
import json, sys
d = json.load(open(sys.argv[1], encoding="utf-8"))
files = d.get("files", {})
want = []
for pref in ("index.js", "menu.html", "play.html"):
    if pref in files:
        want.append(pref)
for p in sorted(files):
    if p.endswith(".css") and p not in want and len(want) < 3:
        want.append(p)
for p in want[:3]:
    print(p, files[p]["h"], files[p]["s"])
PY
)
if [ ${#samples[@]} -eq 0 ]; then
  bad "抽样" "清单里没取到样本"
else
  for row in "${samples[@]}"; do
    read -r p h s <<<"$row"
    tf=$(mktemp)
    curl -sS "$HOST/$p?sharecode=$SC" -o "$tf" --max-time 60 2>/dev/null
    got=$(sha1sum "$tf" | awk '{print $1}')
    gsz=$(stat -c %s "$tf")
    if [ "$got" = "$h" ] && [ "$gsz" = "$s" ]; then
      ok "SHA-1 $p" "${got:0:10}… / ${gsz}B"
    else
      bad "SHA-1 $p" "线上 ${got:0:10}…/${gsz}B ≠ 清单 ${h:0:10}…/${s}B"
    fi
    rm -f "$tf"
  done
fi
rm -f "$tmpj"

echo
echo "----------------------------------------"
printf "通过 %d 项，失败 %d 项\n" "$pass" "$fail"
[ "$fail" -eq 0 ] || exit 1
echo "线上校验全部通过。"
