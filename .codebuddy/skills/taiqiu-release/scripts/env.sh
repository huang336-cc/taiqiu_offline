#!/usr/bin/env bash
# 仓库自包含路径解析：任意 agent clone 仓库后无需改路径即可执行发布流程。
# 目录层级：<repo>/.codebuddy/skills/taiqiu-release/scripts/env.sh
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKILLS_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
REPO_ROOT="$(cd "$SKILLS_ROOT/../.." && pwd)"

# 兼容两种目录布局：① clone 仓库后源码直接在根下 ② 沙箱内源码在 dev/source/
_pick_dir() { for _p in "$@"; do [ -d "$_p" ] && { printf '%s' "$_p"; return; }; done; printf '%s' "$1"; }
WEB="${WEB_DIR:-$(_pick_dir "$REPO_ROOT/billiards-cn" "$REPO_ROOT/dev/source/billiards-cn")}"
APK_DIR="${APK_DIR_OVERRIDE:-$(_pick_dir "$REPO_ROOT/billiards-apk" "$REPO_ROOT/dev/source/billiards-apk")}"
DIST="${WEB}/dist"
ANDROID_SDK="${ANDROID_SDK:-${SDK_DIR:-$REPO_ROOT/dev/sdk}}"
CHANGELOG_SKILL="${CHANGELOG_SKILL:-$SKILLS_ROOT/changelog-builder}"
GITHUB_SKILL="${GITHUB_SKILL:-$SKILLS_ROOT/taiqiu-github}"

# 投放目标：默认指向本项目线上站点，可用环境变量覆盖
HOST="${HOST:-https://a7b9dc0cd0da80587.app.workbuddy.host}"
SC="${SHARECODE:-I67DJCFW6E}"
SITE_URL="$HOST/?sharecode=$SC"
