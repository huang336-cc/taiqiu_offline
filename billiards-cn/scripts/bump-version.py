#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
统一升级版本号（仓库内开发用；发布流水线使用同一套规则）。

v2.4.7 重写（P2 版本同步漂移修复）：
  旧脚本只认 v1.3.N、硬编码 /workspace/publish-site，早已失效。
  现在与发布流水线使用同一套语义版本 + 构建戳规则，全部路径相对本脚本：

    dist/menu.html       __BILLIARDS_VERSION__ = "X.Y.Z-YYMMDDNN"
    src/utils/version.ts VERSION = 'YYMMDD.NN'
    package.json         "version": "X.Y.Z"
    dist/index.html      下载链接中的旧版 APK / ZIP 文件名同步为新版
    dist/*.html          本地 JS/CSS 的 ?v= 缓存参数（经 tools/publish/sync-assets.js）

用法：
   python3 scripts/bump-version.py              # patch +1
   python3 scripts/bump-version.py 2.5.0        # 指定版本
   python3 scripts/bump-version.py --sync       # 只同步缓存参数，不升版本
   python3 scripts/bump-version.py --dry-run    # 只打印将发生的变更
"""
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, "dist")
MENU = os.path.join(DIST, "menu.html")
INDEX = os.path.join(DIST, "index.html")
VERSION_TS = os.path.join(ROOT, "src", "utils", "version.ts")
PKG = os.path.join(ROOT, "package.json")
SYNC_ASSETS = os.path.join(ROOT, "tools", "publish", "sync-assets.js")

CST = timezone(timedelta(hours=8))
FULL_RE = re.compile(r'__BILLIARDS_VERSION__\s*=\s*"(\d+\.\d+\.\d+)-(\d{6})(\d{2})"')


def read_current():
    with open(MENU, encoding="utf-8") as f:
        m = FULL_RE.search(f.read())
    if not m:
        sys.exit('✗ dist/menu.html 里找不到 __BILLIARDS_VERSION__ = "X.Y.Z-YYMMDD.NN"')
    return m.group(1), f"{m.group(2)}.{m.group(3)}"


def next_stamp(cur_ts):
    now = datetime.now(CST)
    today = now.strftime("%y%m%d")
    seq = int(cur_ts.split(".")[1]) + 1 if cur_ts.split(".")[0] == today else 1
    return f"{today}.{seq:02d}"


def bump_patch(version):
    major, minor, patch = version.split(".")
    return f"{major}.{minor}.{int(patch) + 1}"


def sync_assets():
    if os.path.exists(SYNC_ASSETS):
        subprocess.run(["node", SYNC_ASSETS, f"--dist={DIST}"], check=True)


def main():
    args = [a for a in sys.argv[1:] if a not in ("--sync", "--dry-run")]
    sync_only = "--sync" in sys.argv[1:]
    dry_run = "--dry-run" in sys.argv[1:]

    old_ver, old_ts = read_current()
    if sync_only:
        sync_assets()
        return

    if args:
        new_ver = args[0]
        if not re.fullmatch(r"\d+\.\d+\.\d+", new_ver):
            sys.exit(f"✗ 版本号必须形如 2.5.0，收到：{new_ver}")
    else:
        new_ver = bump_patch(old_ver)

    new_ts = next_stamp(old_ts)
    ts_nodot = new_ts.replace(".", "")

    if dry_run:
        print(f"[dry-run] {old_ver} ({old_ts}) → {new_ver} ({new_ts})")
        return

    # 1) dist/menu.html
    with open(MENU, encoding="utf-8") as f:
        menu = f.read()
    menu, n = re.subn(
        r'__BILLIARDS_VERSION__\s*=\s*"[^"]+"',
        f'__BILLIARDS_VERSION__ = "{new_ver}-{ts_nodot}"',
        menu,
        count=1,
    )
    if n != 1:
        sys.exit("✗ 更新 menu.html 版本号失败")
    with open(MENU, "w", encoding="utf-8") as f:
        f.write(menu)

    # 2) src/utils/version.ts
    with open(VERSION_TS, encoding="utf-8") as f:
        ts_src = f.read()
    ts_src, n = re.subn(r"VERSION = '[^']+'", f"VERSION = '{new_ts}'", ts_src, count=1)
    if n != 1:
        sys.exit("✗ 更新 version.ts 失败")
    with open(VERSION_TS, "w", encoding="utf-8") as f:
        f.write(ts_src)

    # 3) package.json
    if os.path.exists(PKG):
        with open(PKG, encoding="utf-8") as f:
            pkg = json.load(f)
        pkg["version"] = new_ver
        with open(PKG, "w", encoding="utf-8") as f:
            json.dump(pkg, f, ensure_ascii=False, indent=2)
            f.write("\n")

    # 4) dist/index.html 下载文件名随版本滚动
    if os.path.exists(INDEX):
        with open(INDEX, encoding="utf-8") as f:
            idx = f.read()
        idx = idx.replace(f"billiards-cn-v{old_ver}.apk", f"billiards-cn-v{new_ver}.apk")
        idx = idx.replace(f"release-v{old_ver}.zip", f"release-v{new_ver}.zip")
        with open(INDEX, "w", encoding="utf-8") as f:
            f.write(idx)

    # 5) 所有 HTML 本地 JS/CSS 缓存参数
    sync_assets()

    print(f"版本：{old_ver} ({old_ts}) → {new_ver} ({new_ts})")
    print(f"  {MENU}\n  {VERSION_TS}\n  {PKG}")


if __name__ == "__main__":
    main()
