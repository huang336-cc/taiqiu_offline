#!/usr/bin/env bash
# 把仓库内留档的 CI 定义安装到 .github/workflows/ci.yml 并推送。
#
# 背景：GitHub REST / Git Data API 禁止令牌写入 .github/workflows/*（返回 404），
# 只能经 git 传输通道提交。若推送时 github.com:443 不可达，CI 定义先留在
# .codebuddy/skills/taiqiu-github/ci/ci.yml，网络恢复后执行本脚本即可补齐。
set -euo pipefail
SKILL_DIR="$(cd "$(dirname "$0")/.." && pwd)"
REPO_ROOT="$(cd "$SKILL_DIR/../../.." && pwd)"
SRC="$SKILL_DIR/ci/ci.yml"
DST="$REPO_ROOT/.github/workflows/ci.yml"

mkdir -p "$(dirname "$DST")"
cp "$SRC" "$DST"
echo "已安装：$DST"
echo "请在仓库根目录执行：git add .github/workflows/ci.yml && git commit -m 'ci: 启用前端质量门禁' && git push origin main"
