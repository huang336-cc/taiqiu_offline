#!/usr/bin/env python3
"""Git Data API 版同步：github.com:443 连不上时的兜底通道。

不 clone、不 push，纯 REST：
  1. 本地文件算 git blob sha（sha1("blob <len>\\0" + content)），与远端 tree 直接比对
     —— 内容没变的文件一次下载都不需要
  2. 只上传变化的 blob
  3. 用 base_tree + 变更项 + 删除项（sha=null）拼一棵新 tree
  4. 建 commit、快进 refs/heads/main

用法：
  python3 api_sync.py --message "v1.20.0: 开球权设置"
  python3 api_sync.py --message "..." --dry
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ghlib import BRANCH, OWNER, REPO, GH  # noqa: E402
from sync_repo import MAPS, PROTECT_PREFIX, collect  # noqa: E402

MAX_BLOB = 40 * 1024 * 1024  # 单文件上限，超过说明混进了二进制


def blob_sha_bytes(data: bytes) -> str:
    h = hashlib.sha1()
    h.update(f"blob {len(data)}\0".encode())
    h.update(data)
    return h.hexdigest()


def blob_sha(path: str) -> str:
    size = os.path.getsize(path)
    h = hashlib.sha1()
    h.update(f"blob {size}\0".encode())
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--message", "-m", required=True)
    ap.add_argument("--dry", action="store_true")
    ap.add_argument("--no-prune", action="store_true")
    ap.add_argument(
        "--skip-workflows",
        action="store_true",
        help="跳过 .github/workflows/*：GitHub REST/Git Data API 禁止 token 写入 workflow 文件，需 git 通道单独推",
    )
    ap.add_argument(
        "--map",
        action="append",
        default=[],
        metavar="LOCAL:REMOTE",
        help="额外映射，如 /workspace/docs/screenshots:docs/screenshots（可重复）",
    )
    args = ap.parse_args()

    gh = GH()
    head = gh.head_commit(BRANCH)
    head_sha = head["sha"]
    base_tree = head["commit"]["tree"]["sha"]
    tree = gh.tree(BRANCH)
    print(f"  HEAD {head_sha[:7]}  tree {base_tree[:7]}  远端 {len(tree)} 条")

    extra: list[tuple[str, str]] = []
    for m in args.map:
        local, _, remote = m.rpartition(":")
        if not local or not remote:
            raise SystemExit(f"--map 格式应为 LOCAL:REMOTE，收到 {m}")
        extra.append((local, remote))
    want = collect(extra)
    if args.skip_workflows:
        before = len(want)
        want = {k: v for k, v in want.items() if not k.startswith(".github/workflows/")}
        print(f"  --skip-workflows：跳过 {before - len(want)} 个 workflow 文件（改用 git 通道）")
    print(f"  本地待同步 {len(want)} 个文件")

    upserts, deletes = [], []
    for rel, src in sorted(want.items()):
        local_sha = blob_sha(src)
        remote = tree.get(rel)
        if remote and remote.get("sha") == local_sha:
            continue
        if remote and remote.get("type") != "blob":
            continue
        mode = "100755" if src.endswith(".sh") else "100644"
        upserts.append({"rel": rel, "src": src, "sha": local_sha, "mode": mode, "data": None})

    # .gitignore 兜底：APK / 发布包只走 Release 附件。规则缺失时一并补进这次 commit
    r = gh.s.get(
        f"https://api.github.com/repos/{OWNER}/{REPO}/contents/.gitignore",
        headers={"Accept": "application/vnd.github.raw"},
        timeout=30,
    )
    if r.status_code == 200 and "release-*.zip" not in r.text:
        data = (
            r.text.rstrip("\n")
            + "\n\n# Release 附件（发布包体积大，走 Release 而非源码树）\nrelease-*.zip\n"
        ).encode()
        upserts.append(
            {
                "rel": ".gitignore",
                "src": None,
                "sha": blob_sha_bytes(data),
                "mode": "100644",
                "data": data,
            }
        )
        print("  .gitignore 缺 release-*.zip，本次一并补上")

    if not args.no_prune:
        roots = tuple(r + "/" for _, r in list(MAPS) + extra)
        for rel, entry in tree.items():
            # 只处理 blob；tree 条目是目录，删它会连带删掉目录下所有文件
            if entry.get("type") != "blob":
                continue
            if not rel.startswith(roots):
                continue
            # 显式给了 extra 映射时，说明该目录由本地完全接管，撤掉保护前缀
            protect = PROTECT_PREFIX if not extra else (".github", "LICENSE")
            if rel in want or rel.startswith(protect):
                continue
            deletes.append(rel)

    print(f"  上传 {len(upserts)} / 删除 {len(deletes)}")
    for u in upserts[:15]:
        size = len(u["data"]) if u["data"] else os.path.getsize(u["src"])
        print(f"    {'M' if u['rel'] in tree else '+'} {u['rel']}  {size // 1024}KB")
    if len(upserts) > 15:
        print(f"    … 其余 {len(upserts) - 15} 个")
    for rel in deletes[:6]:
        print(f"    - {rel}")

    if args.dry or (not upserts and not deletes):
        print("  dry-run 或无需变更")
        return

    items = []
    for u in upserts:
        rel, src, local_sha, mode = u["rel"], u["src"], u["sha"], u["mode"]
        raw = u["data"] if u["data"] is not None else open(src, "rb").read()
        size = len(raw)
        if size > MAX_BLOB:
            raise SystemExit(f"{rel} 有 {size / 1048576:.1f}MB，超过 {MAX_BLOB // 1048576}MB 上限，检查排除规则")
        content = base64.b64encode(raw).decode()
        blob = gh.api("POST", f"/repos/{OWNER}/{REPO}/git/blobs", json={"content": content, "encoding": "base64"})
        if blob["sha"] != local_sha:
            raise SystemExit(f"{rel} blob sha 不一致：远端 {blob['sha']} 本地 {local_sha}")
        items.append({"path": rel, "mode": mode, "type": "blob", "sha": blob["sha"]})
        print(f"    ↑ {rel}", flush=True)

    for rel in deletes:
        items.append({"path": rel, "mode": "100644", "type": "blob", "sha": None})

    new_tree = gh.api(
        "POST",
        f"/repos/{OWNER}/{REPO}/git/trees",
        json={"base_tree": base_tree, "tree": items},
    )
    commit = gh.api(
        "POST",
        f"/repos/{OWNER}/{REPO}/git/commits",
        json={"message": args.message, "tree": new_tree["sha"], "parents": [head_sha]},
    )
    print(f"  新 commit {commit['sha'][:7]}")
    gh.api(
        "PATCH",
        f"/repos/{OWNER}/{REPO}/git/refs/heads/{BRANCH}",
        json={"sha": commit["sha"], "force": False},
    )
    print(f"  已更新 {BRANCH} → {commit['sha'][:7]}")
    print(f"  {commit['html_url']}")


if __name__ == "__main__":
    main()
