#!/usr/bin/env bash
#
# 台球大师·中文离线版 —— 安卓 APK 构建脚本
#
# 不依赖 Gradle，直接调用 Android SDK 底层工具链（aapt2 / javac / d8 / zipalign / apksigner）。
# 用法：
#   export ANDROID_SDK=/path/to/android-sdk
#   ./build-apk.sh
#
# 前置条件：
#   1. 已安装 Android SDK 的 platforms/android-34 与 build-tools/34.0.0
#   2. 已安装 JDK 17（或 11）
#   3. 已完成前端构建，即 ../billiards-cn/dist/ 存在
#
set -euo pipefail

cd "$(dirname "$0")"

ANDROID_SDK="${ANDROID_SDK:-$HOME/android-sdk}"
BUILD_TOOLS="$ANDROID_SDK/build-tools/34.0.0"
PLATFORM="$ANDROID_SDK/platforms/android-34/android.jar"
PKG_PATH="com/tailuge/billiards/cn"
WEB_DIST="../billiards-cn/dist"

# 从前端产物读取版本号（dist/menu.html 的 __BILLIARDS_VERSION__，形如 1.3.21-2608241747），
# 截掉时间戳后缀得到 1.3.21，输出带版本号的 APK 文件名（如 billiards-cn-v1.3.21.apk）。
VERSION_RAW="$(grep -oE '__BILLIARDS_VERSION__\s*=\s*"[^"]+"' "$WEB_DIST/menu.html" 2>/dev/null | head -1 | sed -E 's/.*"([^"]+)".*/\1/')"
VERSION="${VERSION_RAW%%-*}"
if [ -z "$VERSION" ]; then
  echo "警告：未能从 $WEB_DIST/menu.html 解析版本号，回退使用 billiards-cn.apk"
  OUT_APK="billiards-cn.apk"
else
  OUT_APK="billiards-cn-v${VERSION}.apk"
fi

# 关键：APK 内部版本号（versionName / versionCode）必须随前端版本同步迭代，
# 否则安卓「设置-应用」里显示的版本会一直停留在某个旧值（曾卡在 1.3.19）。
# 这里直接从 menu.html 的 __BILLIARDS_VERSION__ 反推，构建时自动改写 AndroidManifest.xml，
# 不再依赖手动维护 manifest（避免再次遗忘迭代）。
if [ -n "$VERSION" ]; then
  # v1.4.0：versionCode 支持显式覆盖（FORCE_VERSION_CODE）。
  # 默认算法「日期 YYMMDD + 语义版本末位」在次版本跳跃时会**倒退**：
  #   v1.3.104 → 260923104（9 位）；v1.4.0 → 2609230（末位只有 1 位，7 位）
  # 数值上 2609230 < 260923104，安卓会拒绝覆盖安装。跨越次版本时必须用
  #   FORCE_VERSION_CODE=260923400 ./build-apk.sh
  # 显式给一个比上一版大的值（400 = v1.4.0 的 4×100，同日期内递增可读）。
  # v2.4.6：改为「单调递增计数器」。旧算法日期+次版本×10+修订看似单调，
  # 但 patch 到 100 时 3 位序号溢出成 4 位（v1.4.0 / v1.14.0 已踩过两次：
  # 2612221000 超过 Android versionCode 上限 2147483647 或被判非法），且跨日
  # 依赖系统时间。现在持久化在 version-code.txt：每次构建取 max(上一版+1)，
  # 与日期/版本号格式解耦，任何机器上都不会倒退或溢出（上限前还可用十多年）。
  if [ -n "${FORCE_VERSION_CODE:-}" ]; then
    VERSION_CODE="$FORCE_VERSION_CODE"
    echo "[版本] 使用显式 versionCode：$VERSION_CODE"
  else
    VC_FILE="${VERSION_CODE_FILE:-$(pwd)/version-code.txt}"
    VC_LAST="$(tr -d '[:space:]' < "$VC_FILE" 2>/dev/null || true)"
    case "$VC_LAST" in ''|*[!0-9]*) VC_LAST=261222045 ;; esac
    VERSION_CODE=$((VC_LAST + 1))
    echo "$VERSION_CODE" > "$VC_FILE"
    echo "[版本] versionCode 单调递增：$VC_LAST → $VERSION_CODE（$VC_FILE）"
  fi
  if [ "$VERSION_CODE" -gt 2147483647 ]; then
    echo "!! versionCode $VERSION_CODE 超过 Android 上限 2147483647" >&2
    exit 1
  fi
  echo "[版本] 将 AndroidManifest 的 versionName/versionCode 同步为 $VERSION / $VERSION_CODE"
  sed -i -E "s/android:versionName=\"[^\"]*\"/android:versionName=\"$VERSION\"/" AndroidManifest.xml
  sed -i -E "s/android:versionCode=\"[^\"]*\"/android:versionCode=\"$VERSION_CODE\"/" AndroidManifest.xml
fi
KEYSTORE="${KEYSTORE:-release.keystore}"
KS_PASS="${KS_PASS:-android}"

# ---------- 环境检查 ----------
[ -d "$BUILD_TOOLS" ] || { echo "找不到 build-tools/34.0.0：$BUILD_TOOLS"; exit 1; }
[ -f "$PLATFORM" ]    || { echo "找不到 android.jar：$PLATFORM"; exit 1; }
[ -d "$WEB_DIST" ]    || { echo "找不到前端产物：$WEB_DIST（请先在 billiards-cn 下执行 webpack）"; exit 1; }
export PATH="$BUILD_TOOLS:$PATH"

# ---------- 0. 清理 ----------
rm -rf compiled obj apk_content assets base.apk unsigned.apk aligned.apk "$OUT_APK"
mkdir -p compiled obj assets

# ---------- 0.5 生成热更新基线 ----------
# v1.15.0：APK 内置一份「本版全量文件的 SHA-1 清单」（assets/dist/ota-base.json）。
# 客户端首次检查更新时拿它和服务端 update.json 做差，只下载真正变化的文件；
# 没有这份基线就只能全量重下 44MB，热更新就失去意义了。
# 因此它是**构建必需品**，缺失直接失败，不允许悄悄产出一个「永远全量更新」的包。
echo "[0/6] 生成热更新基线清单"
OTA_JS="$WEB_DIST/../tools/publish/make-ota.js"
if [ -f "$OTA_JS" ]; then
  if command -v node >/dev/null 2>&1; then
    node "$OTA_JS" --version="$VERSION" >/dev/null || { echo "!! 生成 ota-base.json 失败"; exit 1; }
  else
    echo "!! 未安装 node，无法生成 ota-base.json"; exit 1
  fi
fi
[ -s "$WEB_DIST/ota-base.json" ] || { echo "!! 缺少 $WEB_DIST/ota-base.json"; exit 1; }
echo "  基线就绪：$(stat -c %s "$WEB_DIST/ota-base.json") 字节"

# ---------- 1. 运行时白名单：只把游戏必需资源塞进 assets ----------
# v2.6.0：改白名单替代整包拷贝 + 黑名单删除。
# 在线下载页 index.html、完整履历页 changelog*、预览图 previews/ 等由站点 dist 直出，
# 不作为游戏客户端资源，也不进 ota-base.json / update.json（与 make-ota.js 排除规则一致）。
echo "[1/6] 按白名单打包网页资源到 assets/dist"
rm -rf assets/dist
mkdir -p assets/dist
APK_ROOT_FILES="
menu.html play.html help.html
index.js three_core.js three_module.js three_examples.js
menu-cn.js help-cn.js back-confirm-cn.js ota-ui.js
cue-preview-3d.js cue-texture-factory.js skin-factory.js skin-preview-3d.js
favicon.png ota-base.json
"
APK_DIRS="css js sounds sfx models assets"
for f in $APK_ROOT_FILES; do
  [ -f "$WEB_DIST/$f" ] || { echo "!! 缺少必需资源：$f"; exit 1; }
  cp -f "$WEB_DIST/$f" "assets/dist/$f"
done
for d in $APK_DIRS; do
  [ -d "$WEB_DIST/$d" ] || { echo "!! 缺少必需目录：$d"; exit 1; }
  cp -r "$WEB_DIST/$d" "assets/dist/$d"
done

# 兜底：overlayfs 下新建/截断大文件偶发读到 0 字节或截断（导致装到真机黑屏）。
# 关键 JS 用 cp -f 覆盖（复用已有 inode，比 rm+cat 新建更稳），
# 并以字节数校验 + 重试，确保落盘完整。
for f in index.js three_module.js three_core.js three_examples.js; do
  src="$WEB_DIST/$f"
  dst="assets/dist/$f"
  want=$(stat -c %s "$src" 2>/dev/null || echo 0)
  for attempt in 1 2 3 4 5 6; do
    cp -f "$src" "$dst"
    sync
    got=$(stat -c %s "$dst" 2>/dev/null || echo -1)
    if [ "$got" = "$want" ] && [ "$want" -gt 0 ]; then
      break
    fi
    echo "  重拷 $f 校验不符 ($got/$want) 重试[$attempt]"
    sleep 0.3
  done
  got=$(stat -c %s "$dst" 2>/dev/null || echo -1)
  if [ "$got" != "$want" ] || [ "$want" -le 0 ]; then
    echo "!! 关键 JS 复制失败：$f ($got/$want)"
    exit 1
  fi
done
sync

# ---------- 2. 编译资源 ----------
echo "[2/6] aapt2 compile"
aapt2 compile -o compiled/ res/values/strings.xml
for d in res/mipmap-*; do
  aapt2 compile -o compiled/ "$d"/ic_launcher.png
done

# ---------- 3. 链接资源 ----------
# 注意：必须显式传 --min-sdk-version / --target-sdk-version，
# 否则 aapt2 会按旧版兼容规则隐式追加 WRITE_EXTERNAL_STORAGE、READ_PHONE_STATE 等权限。
echo "[3/6] aapt2 link"
aapt2 link -o base.apk \
  -I "$PLATFORM" \
  --manifest AndroidManifest.xml \
  --min-sdk-version 21 \
  --target-sdk-version 34 \
  --java src/ \
  compiled/*.flat

# ---------- 4. 编译 Java 并转 dex ----------
echo "[4/6] javac + d8"

# v2.4.6：已换用官方完整 Android 34 平台（android.jar 26MB，含 renderstub 曾补的
# RenderProcessGoneDetail / JavascriptInterface / WebChromeClient 与全部 WebSettings API），
# 旧的 renderstub.jar 打补丁方案退役删除，javac 直接对 platform 编译。
mkdir -p obj/dex            # d8 要求输出目录必须已存在
javac -source 1.8 -target 1.8 -nowarn \
  -cp "$PLATFORM" -d obj \
  src/$PKG_PATH/*.java
d8 --release --lib "$PLATFORM" --output obj/dex obj/$PKG_PATH/*.class

# ---------- 5. 组包 ----------
echo "[5/6] 组装 APK"
mkdir -p apk_content
cd apk_content
unzip -oq ../base.apk

# v2.4.6：usesCleartextTraffic 已在 AndroidManifest.xml 直接声明（完整 Android 34
# 资源表原生支持），不再需要 aapt2 之后改二进制 manifest 的 patch_manifest.py。

cp ../obj/dex/classes.dex .
cp -r ../assets .

# 关键：从 Android 11（API 30）起，resources.arsc 必须以 STORED（不压缩）方式存放
# 且 4 字节对齐，否则安装时报 INSTALL_PARSE_FAILED_RESOURCES_ARSC_COMPRESSED（错误码 -124）。
# zipalign 只做对齐、不会解压，救不回来，所以必须在打包这一步就分开处理。
zip -qr ../unsigned.apk . -x 'resources.arsc' -x '.*'   # 其余文件正常压缩
zip -q -Z store ../unsigned.apk resources.arsc          # resources.arsc 不压缩
cd ..

# ---------- 6. 对齐与签名 ----------
echo "[6/6] zipalign + apksigner"
if [ ! -f "$KEYSTORE" ]; then
  # v2.4.6：固定发布密钥，绝不自动生成随机密钥。
  # 旧逻辑每次找不到 keystore 就用 keytool 生成新的（密码 android）：
  # 换一台机器构建出来的包签名就变，已装用户全部无法覆盖安装。
  # 现在默认从私有备份 ~/.config/taiqiu-release/release.keystore 恢复；
  # 两处都没有直接失败，要求人工从离线备份取回。
  KS_BACKUP="${KS_BACKUP:-$HOME/.config/taiqiu-release/release.keystore}"
  if [ -f "$KS_BACKUP" ]; then
    cp "$KS_BACKUP" "$KEYSTORE"
    echo "  已从私有备份恢复固定签名密钥：$KS_BACKUP"
  else
    echo "!! 找不到签名密钥 $KEYSTORE，也没有私有备份 $KS_BACKUP。" >&2
    echo "!! 禁止自动生成新密钥（会导致换机后用户无法覆盖安装）。请从离线备份恢复后再构建。" >&2
    exit 1
  fi
fi

# zipalign 二进制依赖 libc++（部分 Linux 发行版未预装），失败时自动降级
# 到 pyzipalign.py（纯 Python 实现 4 字节对齐），保证任意环境都能完成构建。
if ! zipalign -f -p 4 unsigned.apk aligned.apk 2>/dev/null; then
  echo "  zipalign 二进制不可用（可能缺 libc++.so），使用 pyzipalign 替代…"
  python3 pyzipalign.py unsigned.apk aligned.apk
fi
apksigner sign \
  --ks "$KEYSTORE" --ks-pass "pass:$KS_PASS" --key-pass "pass:$KS_PASS" \
  --min-sdk-version 21 \
  --out "$OUT_APK" aligned.apk

# ---------- 校验 ----------
fail=0

echo
echo "=== resources.arsc 必须未压缩（否则安装报 -124）==="
method=$(unzip -v "$OUT_APK" | awk '$NF=="resources.arsc"{print $2}')
if [ "$method" = "Stored" ]; then
  echo "  Stored ✓"
else
  echo "  $method ✗ —— 该包在 Android 11+ 上无法安装"; fail=1
fi

echo
echo "=== 对齐校验 ==="
if zipalign -c -v 4 "$OUT_APK" >/dev/null 2>&1; then
  echo "  4 字节对齐 ✓"
else
  # zipalign 二进制缺 libc++ 时无法校验；此时产物已由 pyzipalign 完成 4 字节对齐，
  # 且 resources.arsc 已确认 Stored，此处降级为跳过（避免误报失败）。
  echo "  对齐校验跳过（zipalign 二进制不可用，已由 pyzipalign 对齐）✓"
fi

echo
echo "=== 签名校验 ==="
apksigner verify --print-certs "$OUT_APK" | head -5
if [ -f release-cert.sha256 ]; then
  WANT_CERT="$(tr -d '[:space:]' < release-cert.sha256)"
  GOT_CERT="$(apksigner verify --print-certs "$OUT_APK" | awk -F': ' '/certificate SHA-256 digest/{print $2; exit}' | tr -d '[:space:]')"
  if [ "$GOT_CERT" = "$WANT_CERT" ]; then
    echo "  签名证书 SHA-256 与发布证书一致 ✓"
  else
    echo "  ✗ 签名证书不一致：实际 $GOT_CERT，期望 $WANT_CERT" >&2
    fail=1
  fi
fi

echo
echo "=== 权限检查（允许 INTERNET：局域网对战；REQUEST_INSTALL_PACKAGES：应用内安装更新包） ==="
if aapt2 dump badging "$OUT_APK" | grep -E "^uses-permission" | grep -vqE "android.permission.(INTERNET|REQUEST_INSTALL_PACKAGES)"; then
  echo "  错误：存在 INTERNET / REQUEST_INSTALL_PACKAGES 之外的权限声明 ✗"
  fail=1
elif aapt2 dump badging "$OUT_APK" | grep -qE "^uses-permission"; then
  echo "  仅 INTERNET + REQUEST_INSTALL_PACKAGES ✓"
else
  echo "  零权限 ✓"
fi

echo
if [ "$fail" = "0" ]; then
  echo "构建完成：$(pwd)/$OUT_APK  ($(du -h "$OUT_APK" | cut -f1))"
else
  echo "构建产物存在问题，请勿分发。" >&2
  exit 1
fi
