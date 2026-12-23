#!/usr/bin/env python3
"""发布包 ZIP 内容门禁：既不缺文件，也不塞垃圾导致体积膨胀。

用法：
  python3 verify-release-zip.py <zip路径> <版本号>
  python3 verify-release-zip.py dist/release-v2.0.18.zip 2.0.18

检查三类，任一失败即 exit 1（禁止视为发布成功）：
  1. 垃圾文件：崩溃转储 core.<数字>、签名缓存 *.idsig、_backup/、docs/backup*、
     docs/legacy/、node_modules/、__pycache__/、历史 apk/zip、构建中间产物等一律不得进包。
  2. 必需文件：APK、前端 dist 产物、前端源码 src/、APK 工程构建脚本与密钥、
     根目录文档、发布包自身携带的 PUBLISH_RULES.md 等，缺一即失败（防过度排除）。
  3. 体积上限：默认 60MB。正常包约 38MB，超限说明又把大文件塞进来了。

设计背景（v2.0.18 事故）：
  打包脚本 make-zip.sh 依赖 rsync 做排除；沙箱里 rsync 缺失时会落到 cp -a 兜底分支，
  把 .apk.idsig(196 个) / _backup(114 个 .bak) / core dump / docs/backup 全拷进包，
  ZIP 从 38MB 涨到 93MB。本脚本作为发布前的最后一道门禁，无论打包走哪条分支，
  只要在 zip 里发现垃圾或缺文件就拦下，避免问题随版本迭代累积。
"""
from __future__ import annotations

import os
import re
import sys
import zipfile

MAX_MB = 60.0

# ---------- 垃圾规则：(名称, 正则) 正则匹配 zip 内的相对路径 ----------
# 只列「确定无分发价值」的项；正常文件名（如 three_core.js）不受影响。
GARBAGE_PATTERNS = [
    ("崩溃转储 core.<数字>", re.compile(r"(^|/)core\.\d+($|/)")),
    ("签名缓存 .idsig", re.compile(r"\.idsig$", re.I)),
    ("备份目录 _backup/", re.compile(r"(^|/)_backup/")),
    ("文档备份 docs/backup*", re.compile(r"/docs/backup[^/]*/")),
    ("文档备份 docs/legacy/", re.compile(r"/docs/legacy/")),
    ("依赖 node_modules/", re.compile(r"(^|/)node_modules/")),
    ("Python 缓存 __pycache__/", re.compile(r"(^|/)__pycache__/")),
    ("构建中间产物 apk_content/", re.compile(r"/apk_content/")),
    ("构建中间产物 compiled/", re.compile(r"/compiled/")),
    ("构建中间产物 /obj/", re.compile(r"/obj/")),
    ("日志/临时文件", re.compile(r"\.(log|tmp|swp)$", re.I)),
    ("DS_Store", re.compile(r"(^|/)\.DS_Store$")),
]

APK_RE = re.compile(r"\.apk$", re.I)
ZIP_RE = re.compile(r"\.zip$", re.I)


def required_patterns(version: str):
    """必需文件：(名称, 正则) 列表。默认包不含 sdk（WITH_SDK=0），故 sdk/ 不列为必需。"""
    return [
        ("当前版本 APK", re.compile(rf"^billiards-cn-v{re.escape(version)}\.apk$")),
        ("前端 index.html", re.compile(r"^source/billiards-cn/dist/index\.html$")),
        ("前端 index.js", re.compile(r"^source/billiards-cn/dist/index\.js$")),
        ("前端 menu.html", re.compile(r"^source/billiards-cn/dist/menu\.html$")),
        ("OTA 清单 update.json", re.compile(r"^source/billiards-cn/dist/update\.json$")),
        ("OTA 基线 ota-base.json", re.compile(r"^source/billiards-cn/dist/ota-base\.json$")),
        ("前端源码 src/", re.compile(r"^source/billiards-cn/src/.+")),
        ("APK 构建脚本", re.compile(r"^source/billiards-apk/build-apk\.sh$")),
        ("APK Manifest", re.compile(r"^source/billiards-apk/AndroidManifest\.xml$")),
        ("APK 签名密钥", re.compile(r"^source/billiards-apk/[^/]*\.keystore$")),
        ("APK 工程源码", re.compile(r"^source/billiards-apk/src/.+")),
        ("发版说明 RELEASE_NOTES.md", re.compile(r"^RELEASE_NOTES\.md$")),
        ("发布约束 PUBLISH_RULES.md", re.compile(r"^PUBLISH_RULES\.md$")),
        ("构建指南 BUILDING.md", re.compile(r"^BUILDING\.md$")),
        ("发布中心 published.html", re.compile(r"^published\.html$")),
        ("README.md", re.compile(r"^README\.md$")),
    ]


def main() -> int:
    if len(sys.argv) != 3:
        print("用法：python3 verify-release-zip.py <zip路径> <版本号>", file=sys.stderr)
        return 2
    zip_path, version = sys.argv[1], sys.argv[2]
    if not os.path.isfile(zip_path):
        print(f"✗ 找不到发布包：{zip_path}", file=sys.stderr)
        return 2

    size_mb = os.path.getsize(zip_path) / 1048576
    with zipfile.ZipFile(zip_path) as zf:
        bad = zf.testzip()
        if bad is not None:
            print(f"✗ ZIP 损坏，首个错误条目：{bad}", file=sys.stderr)
            return 1
        names = zf.namelist()

    print(f"发布包：{zip_path}")
    print(f"版本：{version}   体积：{size_mb:.1f} MB   条目：{len(names)}")
    print("-" * 56)

    failed = False

    # 1) 垃圾检查
    print("[1/3] 垃圾文件检查")
    top_apk = f"billiards-cn-v{version}.apk"
    garbage_hits = []
    for label, pat in GARBAGE_PATTERNS:
        hits = [n for n in names if pat.search(n)]
        if hits:
            garbage_hits.append((label, hits))
    for n in names:
        if APK_RE.search(n) and n != top_apk:
            garbage_hits.append(("历史/多余 apk", [n]))
        if ZIP_RE.search(n):
            garbage_hits.append(("内嵌 zip", [n]))
    if garbage_hits:
        failed = True
        for label, hits in garbage_hits[:20]:
            sample = ", ".join(hits[:3])
            more = f" …共 {len(hits)} 个" if len(hits) > 3 else ""
            print(f"  ✗ {label}：{sample}{more}")
    else:
        print("  ✓ 无崩溃转储 / idsig / 备份 / 缓存 / 历史 apk")

    # 2) 必需文件检查
    print("[2/3] 必需文件检查")
    reqs = required_patterns(version)
    missing = [label for label, pat in reqs if not any(pat.match(n) for n in names)]
    if missing:
        failed = True
        for label in missing:
            print(f"  ✗ 缺少：{label}")
    else:
        print(f"  ✓ {len(reqs)} 类必需文件齐全")

    # 3) 体积检查
    print("[3/3] 体积上限检查")
    if size_mb > MAX_MB:
        failed = True
        print(f"  ✗ {size_mb:.1f} MB 超过上限 {MAX_MB:.0f} MB（多半又混入了大文件）")
    else:
        print(f"  ✓ {size_mb:.1f} MB ≤ {MAX_MB:.0f} MB")

    print("-" * 56)
    if failed:
        print("❌ 发布包门禁未通过：禁止视为发布成功，先修 make-zip.sh 排除规则再重打。")
        return 1
    print("✅ 发布包门禁通过：不缺文件、无垃圾、体积正常。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
