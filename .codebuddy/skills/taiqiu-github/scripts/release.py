#!/usr/bin/env python3
"""在 GitHub 仓库创建 tag + Release，并把 APK 与完整发布包作为附件上传。

默认附件：dist/billiards-cn-vX.Y.Z.apk、dist/release-vX.Y.Z.zip。
Release 正文默认从 /workspace/RELEASE_NOTES.md 的对应版本段抽取，不手写。

用法：
  python3 release.py --version 1.20.0
  python3 release.py --version 1.20.0 --asset a.apk --asset b.zip
  python3 release.py --version 1.20.0 --notes-file /tmp/body.md --prerelease
"""
from __future__ import annotations

import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ghlib import GH, extract_notes  # noqa: E402

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../.."))
_web = next((p for p in (f"{REPO_ROOT}/billiards-cn", f"{REPO_ROOT}/dev/source/billiards-cn") if os.path.isdir(p)), f"{REPO_ROOT}/billiards-cn")
DIST = os.path.join(_web, "dist")
NOTES = os.path.join(REPO_ROOT, "RELEASE_NOTES.md")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--version", required=True, help="不带 v 前缀，例如 1.20.0")
    ap.add_argument("--notes", default=NOTES, help="发布说明源文件")
    ap.add_argument("--notes-file", default=None, help="直接指定 Release 正文文件")
    ap.add_argument("--asset", action="append", default=[], help="额外/替代附件，可多次")
    ap.add_argument("--no-assets", action="store_true")
    ap.add_argument("--prerelease", action="store_true")
    ap.add_argument(
        "--retag",
        action="store_true",
        help="tag 已存在但落后于 main 时，强制把 tag 移到 main HEAD（正文/附件随后更新）",
    )
    ap.add_argument("--dry", action="store_true")
    args = ap.parse_args()

    ver = args.version
    tag = f"v{ver}"

    # 防呆：版本必须和 OTA 清单一致，否则 tag 指向的产物与线上不是同一份
    upd = os.path.join(DIST, "update.json")
    if os.path.exists(upd):
        meta = json.load(open(upd, encoding="utf-8"))
        if str(meta.get("version")) != ver:
            raise SystemExit(
                f"版本不一致：dist/update.json 是 {meta.get('version')}，参数是 {ver}"
            )
        print(f"  update.json 校验通过：{ver} / minShell {meta.get('minShell')} / {len(meta.get('files', []))} 文件")

    if args.notes_file:
        body = open(args.notes_file, encoding="utf-8").read().strip()
    else:
        body = extract_notes(args.notes, ver)
    if len(body) < 40:
        raise SystemExit(f"Release 正文过短，检查 {args.notes} 里是否有 `# v{ver} 发布说明`")
    print(f"  正文 {len(body)} 字符，首行：{body.splitlines()[0]}")

    # Release 页面自带下载区，这里补一句在线试玩与包内容说明，省得用户翻 README
    body = (
        body.rstrip()
        + "\n\n---\n\n"
        + f"**下载**：`billiards-cn-v{ver}.apk` 为安卓安装包（Android 5.0+，免登录免联网）；"
        + f"`release-v{ver}.zip` 为完整发布包（APK + 前端源码 + 构建产物 + 发布说明）。\n\n"
        + "**在线试玩**：<https://a7b9dc0cd0da80587.app.workbuddy.host/?sharecode=I67DJCFW6E>\n"
    )

    assets = list(args.asset)
    if not assets and not args.no_assets:
        assets = [
            os.path.join(DIST, f"billiards-cn-v{ver}.apk"),
            os.path.join(DIST, f"release-v{ver}.zip"),
        ]
    if not args.no_assets:
        for p in assets:
            if not os.path.isfile(p):
                raise SystemExit(f"缺少附件：{p}")
            print(f"  附件：{p}（{os.path.getsize(p) / 1048576:.1f} MB）")

    if args.dry:
        print("dry-run：不创建 Release")
        return

    gh = GH()

    if args.retag:
        from ghlib import BRANCH, OWNER, REPO

        head = gh.head_commit(BRANCH)
        r = gh.s.request(
            "GET", f"https://api.github.com/repos/{OWNER}/{REPO}/git/ref/tags/{tag}", timeout=30
        )
        if r.status_code == 200 and r.json()["object"]["sha"] != head["sha"]:
            print(f"  tag {tag} 落后于 main，移到 {head['sha'][:7]}")
            gh.api(
                "PATCH",
                f"/repos/{OWNER}/{REPO}/git/refs/tags/{tag}",
                json={"sha": head["sha"], "force": True},
            )
        elif r.status_code == 200:
            print(f"  tag {tag} 已指向 {head['sha'][:7]}")

    rel = gh.upsert_release(tag, f"v{ver}", body, args.prerelease)
    print(f"  Release URL：{rel['html_url']}")

    uploaded = []
    for p in assets:
        data = gh.upload_asset(rel["id"], p)
        uploaded.append({"name": data["name"], "size": data["size"], "url": data["browser_download_url"]})

    # 回读一次，确认附件真的在
    after = gh.api("GET", f"/repos/huang336-cc/taiqiu_offline/releases/{rel['id']}")
    names = sorted(a["name"] for a in after["assets"])
    print(f"  附件核对：{names}")
    total = sum(a["size"] for a in after["assets"]) / 1048576
    print(f"  附件合计 {total:.1f} MB / {len(after['assets'])} 个")


if __name__ == "__main__":
    main()
