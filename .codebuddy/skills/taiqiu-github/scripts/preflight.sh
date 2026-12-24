#!/usr/bin/env bash
# 推送前自检：版本一致、附件齐全、说明就位、忽略规则到位、令牌可用。
# 用法：bash preflight.sh 1.20.0
set -uo pipefail

V="${1:-}"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../../../.." && pwd)"
_pick_dir() { for _p in "$@"; do [ -d "$_p" ] && { printf '%s' "$_p"; return; }; done; printf '%s' "$1"; }
SRC="$(_pick_dir "$REPO_ROOT/billiards-cn" "$REPO_ROOT/dev/source/billiards-cn")"
DIST="$SRC/dist"
FAIL=0

say() { printf '%s\n' "$*"; }
ok()  { printf '  OK  %s\n' "$*"; }
bad() { printf '  BAD %s\n' "$*"; FAIL=$((FAIL+1)); }

[ -n "$V" ] || { say "用法：bash preflight.sh 1.20.0"; exit 1; }
say "== 推送 GitHub v$V 自检 =="

# 1. 对外版本两处一致（dist/version.json 是内部构建戳，如 261224.22，不参与比对）
B=$(grep -o '__BILLIARDS_VERSION__ = "[0-9.]*' "$DIST/menu.html" | head -1 | grep -o '[0-9.]*$')
[ "$B" = "$V" ] && ok "menu.html = $B" || bad "menu.html = ${B:-无}"

C=$(python3 -c "import json;print(json.load(open('$DIST/update.json'))['version'])" 2>/dev/null)
[ "$C" = "$V" ] && ok "update.json = $C" || bad "update.json = ${C:-无}"

D=$(python3 -c "import json;print(json.load(open('$DIST/version.json'))['version'])" 2>/dev/null)
say "  --  dist/version.json 内部构建戳 = ${D:-无}（不参与版本比对）"

# 2. 附件
APK="$DIST/billiards-cn-v$V.apk"
ZIP="$DIST/release-v$V.zip"
[ -f "$APK" ] && ok "APK $(du -m "$APK" | cut -f1)MB" || bad "缺 APK：$APK"
[ -f "$ZIP" ] && ok "ZIP $(du -m "$ZIP" | cut -f1)MB" || bad "缺 ZIP：$ZIP"

# 3. 发布说明
grep -q "^# v$V 发布说明" "$REPO_ROOT/RELEASE_NOTES.md" 2>/dev/null \
  && ok "RELEASE_NOTES 有 v$V 段" || bad "RELEASE_NOTES 缺 v$V 段"

# 4. README 双语与版本号
for f in "$REPO_ROOT/README.md" "$REPO_ROOT/README.en.md"; do
  [ -f "$f" ] && ok "$(basename "$f") 存在" || bad "缺 $(basename "$f")"
done
grep -q "$V" "$REPO_ROOT/README.md" 2>/dev/null && ok "README.md 已写版本 $V" || bad "README.md 未提 $V"
grep -q "$V" "$REPO_ROOT/README.en.md" 2>/dev/null && ok "README.en.md 已写版本 $V" || bad "README.en.md 未提 $V"

# 5. 忽略规则（查远端仓库）
if python3 "$SCRIPT_DIR/check_ignore.py" 2>/dev/null; then
  ok "远端 .gitignore 规则齐全"
else
  bad "远端 .gitignore 缺规则（*.apk / release-*.zip / *.keystore）"
fi

# 6. 令牌与仓库可达
if python3 "$SCRIPT_DIR/check_token.py" 2>/dev/null; then
  ok "令牌可用，仓库可访问"
else
  bad "令牌不可用或仓库不可达"
fi

say "== 自检结束：$FAIL 项失败 =="
[ "$FAIL" -eq 0 ]
