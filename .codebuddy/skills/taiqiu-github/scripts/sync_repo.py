#!/usr/bin/env python3
"""把本地源码树同步到 GitHub 仓库 huang336-cc/taiqiu_offline 并推送。

为什么用「本地缓存裸仓库 + git push」而不是 Git Data API：
  仓库已有 870+ 文件、约 64MB，逐文件建 blob 要走几百次请求；本地 commit 一次
  只传增量，快一个数量级。push 在沙箱里偶发 TLS 断连，脚本内置 HTTP/1.1 +
  大 postBuffer + 三次重试。

用法：
  python3 sync_repo.py --message "v1.20.0: 开球权设置"        # 同步 + 提交 + 推送
  python3 sync_repo.py --message "..." --dry                  # 只看差异
  python3 sync_repo.py --message "..." --no-push              # 只提交到本地缓存
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import os
import shutil
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ghlib import BRANCH, OWNER, REPO, find_token  # noqa: E402

CACHE = os.path.expanduser("~/.cache/taiqiu-github/repo")
# 技能位于 <repo>/.codebuddy/skills/taiqiu-github/scripts/，向上四级即仓库根
WORKSPACE = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../.."))


def _pick_dir(*candidates: str) -> str:
    """兼容两种布局：clone 后源码在根下 / 沙箱里源码在 dev/source/ 下。"""
    for p in candidates:
        if os.path.isdir(p):
            return p
    return candidates[0]


# 本地目录 → 仓库内路径（含自包含的发布/检查技能，保证任意 agent 拿到仓库都能发）
MAPS = [
    (_pick_dir(f"{WORKSPACE}/billiards-cn", f"{WORKSPACE}/dev/source/billiards-cn"), "billiards-cn"),
    (_pick_dir(f"{WORKSPACE}/billiards-apk", f"{WORKSPACE}/dev/source/billiards-apk"), "billiards-apk"),
    (f"{WORKSPACE}/.codebuddy/skills", ".codebuddy/skills"),
    (f"{WORKSPACE}/.github", ".github"),
]

# 根级文档：发布包里的 README / 声明直接覆盖仓库根，保证三处同源
ROOT_DOCS = [
    "README.md",
    "README.en.md",
    "RELEASE_NOTES.md",
    "BUILDING.md",
    "ARCHITECTURE.md",
    "PUBLISH_RULES.md",
    "PUBLISHING.md",
    "开源声明.md",
    "PRIVACY_POLICY.md",
]

# 任意层级都跳过的目录名
SKIP_DIR_NAMES = {
    "node_modules",
    ".git",
    "_backup",
    "build",
    "__pycache__",
    "obj",
    "compiled",
    "apk_content",
    ".vscode",
    ".idea",
    ".yarn",
}
# 各源目录自己的额外排除（相对该目录）
EXTRA_SKIP = {
    "billiards-cn": ("docs/legacy/", "docs/backup/", "docs/backup-v1110/"),
    # renderstub.jar 每次构建强制重建；R.java 由 aapt2 link 生成，都不是源码
    "billiards-apk": (
        "lib/",
        "assets/",
        "renderstub.jar",
        "src/com/tailuge/billiards/cn/R.java",
    ),
}
SKIP_EXT = {".apk", ".zip", ".idsig", ".dex", ".ap_", ".pyc", ".map", ".tar", ".gz"}
SKIP_PREFIX = ("core.", "release-")
# 保护：远端独有、本地没有的路径不要被 prune 掉
PROTECT_PREFIX = ("docs/screenshots", ".github", "LICENSE")


def skip(remote_root: str, rel: str) -> bool:
    parts = rel.split("/")
    if any(p in SKIP_DIR_NAMES for p in parts[:-1]):
        return True
    for prefix in EXTRA_SKIP.get(remote_root, ()):
        if rel.startswith(prefix):
            return True
    base = parts[-1]
    if base.startswith(SKIP_PREFIX):
        return True
    if os.path.splitext(base)[1].lower() in SKIP_EXT:
        return True
    if base.endswith(".keystore") or base.endswith(".jks"):
        return True
    return False


def md5(path: str) -> str:
    h = hashlib.md5()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def collect(extra: list[tuple[str, str]] | None = None) -> dict[str, str]:
    """返回 {仓库内相对路径: 本地绝对路径}。

    extra: 额外映射 [(本地目录, 仓库内前缀), ...]，用于 docs/ 等不在源码树里的资产。
    """
    out: dict[str, str] = {}
    for local_root, remote_root in list(MAPS) + list(extra or []):
        if not os.path.isdir(local_root):
            print(f"  ! 跳过不存在的目录 {local_root}")
            continue
        for dp, dn, fn in os.walk(local_root):
            rel_dir = os.path.relpath(dp, local_root).replace(os.sep, "/")
            dn[:] = [d for d in dn if d not in SKIP_DIR_NAMES]
            for f in fn:
                rel = f if rel_dir == "." else f"{rel_dir}/{f}"
                if skip(remote_root, rel):
                    continue
                out[f"{remote_root}/{rel}"] = os.path.join(dp, f)

    for doc in ROOT_DOCS:
        p = os.path.join(WORKSPACE, doc)
        if os.path.isfile(p):
            out[doc] = p
    return out


def run(cmd: list[str], **kw) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, capture_output=True, text=True, **kw)


def ensure_clone(no_fetch: bool = False) -> None:
    if os.path.isdir(os.path.join(CACHE, ".git")):
        print(f"  复用缓存仓库 {CACHE}")
        if no_fetch:
            print("  --no-fetch：跳过远端拉取，使用缓存中的 FETCH_HEAD")
            return
        # HTTP/1.1 比默认 HTTP/2 在沙箱出口更稳（HTTP/2 偶发 GnuTLS -110 断连）
        r = run([
            "git", "-C", CACHE,
            "-c", "http.version=HTTP/1.1",
            "fetch", "--depth", "1", "origin", BRANCH,
        ])
        if r.returncode != 0:
            raise SystemExit(f"git fetch 失败：{r.stderr[:400]}")
        run(["git", "-C", CACHE, "reset", "--hard", "FETCH_HEAD"])
        return
    os.makedirs(os.path.dirname(CACHE), exist_ok=True)
    shutil.rmtree(CACHE, ignore_errors=True)
    print(f"  首次克隆到 {CACHE}（约 60MB，可能需要 1~2 分钟）")
    r = run(
        [
            "git",
            "clone",
            "--depth",
            "1",
            f"https://github.com/{OWNER}/{REPO}.git",
            CACHE,
        ]
    )
    if r.returncode != 0:
        raise SystemExit(f"git clone 失败：{r.stderr[:400]}")


def sync_readme_version() -> None:
    """把三处 README 的当前版本行与徽章同步到最新 dist/update.json。

    发布时间取 update.json 的 releaseDate（YYYY-MM-DD HH:mm:ss，精确到秒），
    避免 GitHub 简介版本号停滞、或只写日期缺少时分秒。
    """
    import json
    import re

    p = os.path.join(MAPS[0][0], "dist", "update.json")
    if not os.path.isfile(p):
        return
    try:
        with open(p, encoding="utf-8") as f:
            data = json.load(f)
        ver = str(data.get("version", ""))
        date = str(data.get("releaseDate", ""))
    except Exception:
        return
    if not re.fullmatch(r"\d+\.\d+\.\d+", ver) or not re.fullmatch(
        r"\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}", date
    ):
        return
    cn_pat = r"(?m)^- 当前版本：\*\*v[\d.]+\*\*（[^）]*）$"
    en_pat = r"(?m)^- Current version: \*\*v[\d.]+\*\* \([^)]*\)$"
    targets = [
        (os.path.join(WORKSPACE, "README.md"), cn_pat, f"- 当前版本：**v{ver}**（{date}）"),
        (os.path.join(WORKSPACE, "README.en.md"), en_pat, f"- Current version: **v{ver}** ({date})"),
        (os.path.join(MAPS[0][0], "README.md"), cn_pat, f"- 当前版本：**v{ver}**（{date}）"),
    ]
    for path, pat, repl in targets:
        if not os.path.isfile(path):
            continue
        with open(path, encoding="utf-8") as f:
            s = f.read()
        s2 = re.sub(pat, repl, s)
        s2 = re.sub(r"version-v[\d.]+-blue\.svg", f"version-v{ver}-blue.svg", s2)
        if s2 != s:
            with open(path, "w", encoding="utf-8") as f:
                f.write(s2)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--message", "-m", required=True, help="提交信息")
    ap.add_argument("--dry", action="store_true", help="只统计差异，不写盘")
    ap.add_argument("--no-push", action="store_true", help="只提交不推送")
    ap.add_argument("--no-prune", action="store_true", help="不删除远端多余文件")
    ap.add_argument("--no-fetch", action="store_true", help="跳过远端拉取，使用刚拉取过的缓存 HEAD")
    args = ap.parse_args()

    sync_readme_version()
    ensure_clone(args.no_fetch)
    want = collect()
    print(f"  本地待同步 {len(want)} 个文件")

    added, updated, removed = [], [], []
    for rel, src in want.items():
        dst = os.path.join(CACHE, rel)
        if not os.path.exists(dst):
            added.append(rel)
        elif os.path.getsize(dst) != os.path.getsize(src) or md5(dst) != md5(src):
            updated.append(rel)

    if not args.no_prune:
        roots = tuple(r + "/" for _, r in MAPS)
        for dp, dn, fn in os.walk(CACHE):
            if ".git" in dp.split(os.sep):
                continue
            dn[:] = [d for d in dn if d != ".git"]
            for f in fn:
                p = os.path.join(dp, f)
                rel = os.path.relpath(p, CACHE).replace(os.sep, "/")
                # 只清理受管目录内的多余文件；根级文档只增不删（远端独有文档如 开源声明.md 要保留）
                if not rel.startswith(roots):
                    continue
                if rel in want:
                    continue
                if rel.startswith(PROTECT_PREFIX):
                    continue
                removed.append(rel)

    print(f"  新增 {len(added)} / 更新 {len(updated)} / 删除 {len(removed)}")
    for tag, items in (("+", added), ("M", updated), ("-", removed)):
        for rel in items[:12]:
            print(f"    {tag} {rel}")
        if len(items) > 12:
            print(f"    … 其余 {len(items) - 12} 个")

    if args.dry:
        return

    for rel in added + updated:
        dst = os.path.join(CACHE, rel)
        os.makedirs(os.path.dirname(dst) or CACHE, exist_ok=True)
        shutil.copy2(want[rel], dst)
    for rel in removed:
        os.remove(os.path.join(CACHE, rel))
        d = os.path.dirname(os.path.join(CACHE, rel))
        while d.startswith(CACHE) and d != CACHE and not os.listdir(d):
            os.rmdir(d)
            d = os.path.dirname(d)

    # .gitignore 兜底：APK 与发布包只走 Release 附件，绝不入库
    gi = os.path.join(CACHE, ".gitignore")
    text = open(gi, encoding="utf-8").read() if os.path.exists(gi) else ""
    if "release-*.zip" not in text:
        with open(gi, "a", encoding="utf-8") as f:
            if text and not text.endswith("\n"):
                f.write("\n")
            f.write("\n# Release 附件（发布包体积大，走 Release 而非源码树）\nrelease-*.zip\n")
        print("  .gitignore 追加 release-*.zip")

    run(["git", "-C", CACHE, "config", "user.name", OWNER])
    run(["git", "-C", CACHE, "config", "user.email", f"{OWNER}@users.noreply.github.com"])
    run(["git", "-C", CACHE, "add", "-A"])
    st = run(["git", "-C", CACHE, "status", "--porcelain"]).stdout.strip()
    if not st:
        # 推送失败后重跑时工作区已干净，但本地仍有未推送的 commit，
        # 不能在此 return，否则永远无法续推。
        print("  工作区无变更，跳过提交")
    else:
        run(["git", "-C", CACHE, "commit", "-q", "-m", args.message])
        head = run(["git", "-C", CACHE, "log", "--oneline", "-1"]).stdout.strip()
        print(f"  已提交：{head}")

    if args.no_push:
        return

    token = find_token()
    hdr = "Authorization: Basic " + base64.b64encode(
        f"x-access-token:{token}".encode()
    ).decode()
    env = dict(os.environ, GIT_TERMINAL_PROMPT="0")
    for attempt in range(3):
        print(f"  推送（第 {attempt + 1} 次）…")
        r = run(
            [
                "git",
                "-C",
                CACHE,
                "-c",
                "http.version=HTTP/1.1",
                "-c",
                "http.postBuffer=524288000",
                "-c",
                "http.lowSpeedLimit=1000",
                "-c",
                "http.lowSpeedTime=60",
                "-c",
                f"http.extraHeader={hdr}",
                "push",
                "origin",
                f"HEAD:{BRANCH}",
            ],
            env=env,
        )
        if r.returncode == 0:
            print("  推送成功")
            return
        print(f"  推送失败：{(r.stderr or r.stdout)[-400:]}")
    raise SystemExit("推送三次均失败：commit 已保存在本地缓存，可直接重跑本脚本续推")


if __name__ == "__main__":
    main()
