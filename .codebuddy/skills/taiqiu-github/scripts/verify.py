#!/usr/bin/env python3
"""推送后校验：远程文件大小是否与本地一致、有没有垃圾入库、Release 附件是否齐全。

用法：
  python3 verify.py --version 1.20.0
  python3 verify.py --version 1.20.0 --sample 40
"""
from __future__ import annotations

import argparse
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ghlib import GH  # noqa: E402

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../.."))
_web = next((p for p in (f"{REPO_ROOT}/billiards-cn", f"{REPO_ROOT}/dev/source/billiards-cn") if os.path.isdir(p)), f"{REPO_ROOT}/billiards-cn")
DIST = os.path.join(_web, "dist")
CACHE = os.path.expanduser("~/.cache/taiqiu-github/repo")


def local_path(rel: str) -> str:
    """仓库路径 → 本地源文件；优先本地源码树（api_sync 不更新缓存仓库）。

    根级文档（README / RELEASE_NOTES 等）直接位于 REPO_ROOT，不在 dev/source/ 下。
    """
    if "/" not in rel:
        return os.path.join(REPO_ROOT, rel)
    prefix = "" if os.path.isdir(f"{REPO_ROOT}/billiards-cn") else "dev/source/"
    return os.path.join(REPO_ROOT, prefix, rel)

KEY_FILES = [
    "README.md",
    "README.en.md",
    "RELEASE_NOTES.md",
    "billiards-cn/dist/update.json",
    "billiards-cn/dist/index.html",
    "billiards-cn/dist/menu.html",
    "billiards-cn/dist/index.js",
    "billiards-cn/src/utils/breakorder.ts",
    "billiards-cn/src/network/bot/decision/breaker.ts",
    "billiards-apk/build-apk.sh",
]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--version", default="", help="要核对的 Release 版本（不带 v）")
    ap.add_argument("--sample", type=int, default=0, help="额外抽查 N 个文件")
    args = ap.parse_args()

    gh = GH()
    head = gh.head_commit()
    print(f"HEAD: {head['sha'][:7]}  {head['commit']['message'].splitlines()[0]}")
    print(f"时间: {head['commit']['committer']['date']}")

    tree = gh.tree()
    print(f"仓库条目: {len(tree)}")

    bad = [
        p
        for p in tree
        if p.endswith((".apk", ".zip", ".idsig", ".keystore"))
        or "__pycache__" in p
        or "/core." in p
        or p.startswith("billiards-cn/docs/backup")
    ]
    print(f"垃圾文件: {len(bad)}" + (f" → {bad[:5]}" if bad else "（干净）"))

    print("关键文件：")
    for rel in KEY_FILES:
        local = local_path(rel)
        entry = tree.get(rel)
        if not os.path.exists(local):
            print(f"  ?? {rel} 本地缓存不存在，跳过")
            continue
        size = os.path.getsize(local)
        ok = entry and entry.get("size") == size
        print(
            f"  {'OK ' if ok else 'BAD'} {rel} remote={entry.get('size') if entry else None} local={size}"
        )

    if args.sample:
        miss = [
            p
            for p, e in tree.items()
            if p.startswith("billiards-cn/") and p not in KEY_FILES and e.get("type") == "blob"
        ]
        step = max(1, len(miss) // args.sample)
        print(f"抽查 {min(args.sample, len(miss))} 个文件：")
        wrong = 0
        for p in miss[::step][: args.sample]:
            local = local_path(p)
            if not os.path.exists(local):
                continue
            if tree[p].get("size") != os.path.getsize(local):
                wrong += 1
                print(f"  BAD {p} remote={tree[p].get('size')} local={os.path.getsize(local)}")
        print(f"  抽查不一致 {wrong} 个")

    if args.version:
        rel = gh.get_release(f"v{args.version}")
        if not rel:
            print(f"Release v{args.version}: 不存在")
            return
        print(f"Release v{args.version}: {rel['html_url']}")
        total = 0
        for a in rel["assets"]:
            total += a["size"]
            print(f"  附件 {a['name']}  {a['size'] / 1048576:.1f} MB")
        print(f"  附件合计 {total / 1048576:.1f} MB / {len(rel['assets'])} 个")
        for name in (f"billiards-cn-v{args.version}.apk", f"release-v{args.version}.zip"):
            local = os.path.join(DIST, name)
            hit = next((a for a in rel["assets"] if a["name"] == name), None)
            if os.path.exists(local):
                ok = hit and hit["size"] == os.path.getsize(local)
                print(f"  {'OK ' if ok else 'BAD'} {name} remote={hit['size'] if hit else None} local={os.path.getsize(local)}")


if __name__ == "__main__":
    main()
