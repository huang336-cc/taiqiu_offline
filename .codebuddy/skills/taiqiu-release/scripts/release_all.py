#!/usr/bin/env python3
"""奥特曼的台球 · 全自动端到端发布（一键跑完，无需用户手动任何步骤）。

串起完整链路：
  1) （可选 --merge-pr=N）检查 PR 可合并 + CI 全绿 → squash merge
  2) publish.sh：升号 → 履历 → 构建 → 冒烟 → OTA 清单 → APK → ZIP → 投放 → 线上实测 → 清单全量校验
  3) 文档：自动追加 RELEASE_NOTES 本版说明、同步中英文 README 版本/日期、重打 ZIP（含新说明）
  4) GitHub：按规则（auto=仅 minor/major，always/never）同步 main、建 Release 上传 APK+ZIP、校验
  5) 可选等待 main 的 CI 结束并汇报

用法：
  python3 release-all.sh --version=2.7.1 --body=/tmp/body.txt \
      [--message="v2.7.1: ..."] [--merge-pr=2] [--github=auto|always|never] \
      [--bump=patch|minor|major] [--wait-ci=180]

说明：
  · 不传 --version 时，按当前 dist/menu.html 版本 + --bump（默认 patch）自动计算
  · --body 必填：每行一条「高亮小结：说明」（changelog-builder 规范）
  · 跑完一次动作同时更新：在线站点 + OTA 清单 + APK/ZIP +（按规则）GitHub main/Release
"""
from __future__ import annotations

import argparse
import html
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent
RELEASE_SKILL = SCRIPTS.parent
SKILLS_ROOT = RELEASE_SKILL.parent
ROOT = SKILLS_ROOT.parent.parent


def pick_dir(*candidates: str) -> str:
    for c in candidates:
        if os.path.isdir(c):
            return c
    return candidates[0]


WEB = pick_dir(os.path.join(ROOT, "billiards-cn"), os.path.join(ROOT, "dev/source/billiards-cn"))
DIST = os.path.join(WEB, "dist")
GH_SCRIPTS = os.path.join(SKILLS_ROOT, "taiqiu-github", "scripts")
OWNER, REPO = "huang336-cc", "taiqiu_offline"
SITE_URL = "https://a7b9dc0cd0da80587.app.workbuddy.host/?sharecode=I67DJCFW6E"


def find_token() -> str:
    for k in ("GITHUB_TOKEN", "GH_TOKEN"):
        v = os.environ.get(k)
        if v:
            return v.strip()
    for p in (os.path.expanduser("~/.config/taiqiu-github/token"), "/root/.config/taiqiu-github/token"):
        if os.path.exists(p):
            return open(p, encoding="utf-8").read().strip()
    raise SystemExit("找不到 GitHub 令牌（~/.config/taiqiu-github/token 或 GITHUB_TOKEN）")


def gh_api(method: str, path: str, data: dict | None = None) -> dict:
    url = f"https://api.github.com/repos/{OWNER}/{REPO}{path}"
    raw = json.dumps(data).encode() if data is not None else None
    req = urllib.request.Request(
        url,
        data=raw,
        method=method,
        headers={
            "Authorization": "Bearer " + find_token(),
            "Accept": "application/vnd.github+json",
            "Content-Type": "application/json",
            "User-Agent": "taiqiu-release-all",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=45) as r:
            body = r.read().decode("utf-8", "replace")
            return json.loads(body, strict=False) if body.strip() else {}
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")[:500]
        raise RuntimeError(f"GitHub API {method} {path} → HTTP {e.code}: {detail}") from e
    except Exception as e:
        raise RuntimeError(f"GitHub API {method} {path} 失败: {e}") from e


# ---------------------------------------------------------------- 版本与日志
def current_version() -> str:
    txt = open(os.path.join(DIST, "menu.html"), encoding="utf-8").read()
    m = re.search(r'__BILLIARDS_VERSION__\s*=\s*"(\d+\.\d+\.\d+)', txt)
    if not m:
        raise SystemExit("读不到 dist/menu.html 的 __BILLIARDS_VERSION__")
    return m.group(1)


def next_version(cur: str, bump: str) -> str:
    a, b, c = (int(x) for x in cur.split("."))
    if bump == "major":
        return f"{a + 1}.0.0"
    if bump == "minor":
        return f"{a}.{b + 1}.0"
    return f"{a}.{b}.{c + 1}"


def run(cmd: list[str], cwd: str, log_path: str | None = None, timeout: int | None = None,
        quiet: bool = False, check: bool = True) -> int:
    print(f"\n$ {' '.join(cmd)}", flush=True)
    proc = subprocess.Popen(
        cmd, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1
    )
    logf = open(log_path, "a", encoding="utf-8") if log_path else None
    if logf:
        logf.write(f"\n\n===== $ {' '.join(cmd)} =====\n")
    start = time.time()
    out_tail: list[str] = []
    try:
        assert proc.stdout is not None
        for line in proc.stdout:
            if logf:
                logf.write(line)
            out_tail.append(line.rstrip("\n"))
            out_tail = out_tail[-120:]
            if not quiet:
                sys.stdout.write(line)
                sys.stdout.flush()
            if timeout and time.time() - start > timeout:
                proc.kill()
                raise SystemExit(f"命令超时（{timeout}s）：{' '.join(cmd)}")
        code = proc.wait()
    finally:
        if logf:
            logf.close()
    if check and code != 0:
        print("\n".join(out_tail[-25:]))
        raise SystemExit(f"步骤失败（exit={code}）：{' '.join(cmd)}")
    return code


# ---------------------------------------------------------------- PR 合并
def merge_pr(pr_num: int, merge_method: str, commit_msg: str | None, wait_ci: int) -> str:
    print(f"\n=== 合并 PR #{pr_num} ===")
    pr = gh_api("GET", f"/pulls/{pr_num}")
    if pr.get("merged"):
        print(f"PR #{pr_num} 已合并（{pr.get('merge_commit_sha', '')[:8]}）")
        return pr.get("merge_commit_sha", "")
    if pr.get("state") != "open":
        raise SystemExit(f"PR #{pr_num} 状态为 {pr.get('state')}，不能合并")
    title = pr.get("title", f"PR #{pr_num}")
    head_sha = pr["head"]["sha"]

    # 1) 可合并性（GitHub 计算 mergeable 需要一点时间，轮询几次）
    for _ in range(12):
        pr = gh_api("GET", f"/pulls/{pr_num}")
        if pr.get("mergeable") is True and pr.get("mergeable_state") == "clean":
            break
        if pr.get("mergeable") is False:
            raise SystemExit(f"PR #{pr_num} 存在冲突（mergeable_state={pr.get('mergeable_state')}）")
        print(f"  等待 GitHub 计算可合并状态（当前 {pr.get('mergeable')} / {pr.get('mergeable_state')}）…")
        time.sleep(5)
    else:
        raise SystemExit(f"PR #{pr_num} 长时间未变为可合并（{pr.get('mergeable_state')}）")

    # 2) 等检查全绿（check-runs 为空时短等触发）
    deadline = time.time() + max(wait_ci, 0)
    while True:
        runs = gh_api("GET", f"/commits/{head_sha}/check-runs?per_page=100").get("check_runs", [])
        states = [(r.get("name", "?"), r.get("status"), r.get("conclusion")) for r in runs]
        bad = [s for s in states if s[1] == "completed" and s[2] not in ("success", "neutral", "skipped")]
        pending = [s for s in states if s[1] != "completed"]
        if bad:
            raise SystemExit(f"PR #{pr_num} CI 未通过，禁止合并：{bad}")
        if states and not pending:
            print("  CI 通过：" + ", ".join(f"{n}={c}" for n, _, c in states))
            break
        if time.time() > deadline:
            if not states:
                print("  ⚠ 未发现 check-runs（可能 CI 未触发），按可合并状态继续")
                break
            raise SystemExit(f"PR #{pr_num} CI 等待超时，仍有未完成：{pending}")
        print("  等待 CI： " + (", ".join(f"{n}={s}" for n, s, _ in pending) or "排队中") + " …")
        time.sleep(10)

    # 3) 合并（squash，保留清晰单提交）
    payload: dict = {"merge_method": merge_method, "sha": head_sha,
                     "commit_title": f"{title}" if f"#{pr_num}" in title else f"{title} (#{pr_num})"}
    if commit_msg:
        payload["commit_message"] = commit_msg
    res = gh_api("PUT", f"/pulls/{pr_num}/merge", payload)
    if not res.get("merged"):
        raise SystemExit(f"合并失败：{res}")
    print(f"  ✓ PR #{pr_num} 已合并，merge commit = {res.get('sha', '')[:10]}")
    return res.get("sha", "")


# ---------------------------------------------------------------- 文档自动更新
def body_to_markdown(body_text: str) -> list[str]:
    """把发布文案（HTML 列表或纯文本每行）转成 Markdown 列表项。"""
    text = body_text.strip()
    if "<li" in text.lower():
        items_raw = re.findall(r"<li[^>]*>(.*?)</li>", text, flags=re.I | re.S)
    else:
        items_raw = [ln.strip().lstrip("-•· ").strip() for ln in text.splitlines() if ln.strip()]
    out: list[str] = []
    for it in items_raw:
        s = it.strip()
        s = re.sub(r"</?(b|strong)>", "**", s, flags=re.I)
        s = re.sub(r"</?(i|em)>", "*", s, flags=re.I)
        s = re.sub(r"<code>|</code>", "`", s, flags=re.I)
        s = re.sub(r"<br\s*/?>", " ", s, flags=re.I)
        s = re.sub(r"<[^>]+>", "", s)
        s = html.unescape(re.sub(r"\s+", " ", s)).strip()
        if s:
            out.append(f"- {s}")
    if not out:
        raise SystemExit("发布文案解析为空，无法生成 RELEASE_NOTES")
    return out


def update_release_notes(ver: str, stamp: str, body_path: str) -> None:
    p = os.path.join(ROOT, "RELEASE_NOTES.md")
    s = open(p, encoding="utf-8").read()
    if s.startswith(f"# v{ver} 发布说明"):
        print(f"  RELEASE_NOTES.md 已有 v{ver} 段，跳过")
        return
    body = open(body_path, encoding="utf-8").read()
    items = body_to_markdown(body)
    sec = f"# v{ver} 发布说明\n\n发布时间：{stamp}\n\n" + "\n".join(items) + "\n\n"
    open(p, "w", encoding="utf-8").write(sec + s)
    print(f"  ✓ RELEASE_NOTES.md 已追加 v{ver} 段（{len(items)} 条）")


def update_readmes(ver: str, stamp: str) -> None:
    specs = [
        ("README.md", [
            (r"version-v\d+\.\d+\.\d+-blue\.svg", f"version-v{ver}-blue.svg"),
            (r"- 当前版本：\*\*v\d+\.\d+\.\d+\*\*（[^）\n]+）", f"- 当前版本：**v{ver}**（{stamp}）"),
        ]),
        ("README.en.md", [
            (r"version-v\d+\.\d+\.\d+-blue\.svg", f"version-v{ver}-blue.svg"),
            (r"- Current version: \*\*v\d+\.\d+\.\d+\*\* \([^)\n]+\)", f"- Current version: **v{ver}** ({stamp})"),
        ]),
    ]
    for fn, rules in specs:
        p = os.path.join(ROOT, fn)
        s = open(p, encoding="utf-8").read()
        for pat, rep in rules:
            s2, n = re.subn(pat, rep, s, count=1)
            if n != 1:
                raise SystemExit(f"{fn} 未找到需更新的版本行（pattern={pat}），请检查 README 格式")
            s = s2
        open(p, "w", encoding="utf-8").write(s)
        print(f"  ✓ {fn} 已更新到 v{ver}（{stamp}）")


# ---------------------------------------------------------------- 主流程
def main() -> None:
    ap = argparse.ArgumentParser(description="全自动端到端发布（合并 PR→发布→文档→GitHub→校验）")
    ap.add_argument("--version", default="", help="目标版本，如 2.7.1；缺省按 --bump 自动计算")
    ap.add_argument("--bump", default="patch", choices=["patch", "minor", "major"])
    ap.add_argument("--body", required=True, help="发布文案文件（每行一条「高亮小结：说明」）")
    ap.add_argument("--message", default="", help="GitHub 提交信息；缺省取 vX.Y.Z + 首条要点")
    ap.add_argument("--merge-pr", type=int, default=0, help="先合并该编号 PR（要求可合并且 CI 全绿）")
    ap.add_argument("--merge-method", default="squash", choices=["squash", "merge", "rebase"])
    ap.add_argument("--github", default="auto", choices=["auto", "always", "never"],
                    help="GitHub 同步策略：auto=仅 minor/major 推送（默认）；always=总是；never=不推")
    ap.add_argument("--wait-ci", type=int, default=180, help="等待 CI 秒数（PR 合并前 / 推送后）")
    ap.add_argument("--skip-docs", action="store_true", help="跳过自动更新 README/RELEASE_NOTES 与重打 ZIP")
    ap.add_argument("--dry", action="store_true", help="只预览计划，不做任何修改")
    args = ap.parse_args()

    if not os.path.exists(args.body):
        raise SystemExit(f"找不到文案文件：{args.body}")
    cur = current_version()
    ver = args.version or next_version(cur, args.bump)
    if not re.fullmatch(r"\d+\.\d+\.\d+", ver):
        raise SystemExit(f"版本号不合法：{ver}")
    do_github = args.github == "always" or (args.github == "auto" and ver.endswith(".0"))

    print("=" * 64)
    print(f"全自动发布计划：v{cur} → v{ver}")
    print(f"  文案：{args.body}")
    if args.merge_pr:
        print(f"  ① 合并 PR #{args.merge_pr}（{args.merge_method}）")
    print("  ② publish.sh：升号/构建/冒烟/OTA/APK/ZIP/投放/实测/清单校验")
    if not args.skip_docs:
        print("  ③ 自动写 RELEASE_NOTES、同步中英文 README、重打 ZIP")
    print(f"  ④ GitHub：{'同步 main + Release + verify' if do_github else f'跳过（--github={args.github}）'}")
    print("=" * 64)
    if args.dry:
        print("（--dry：仅预览，未执行任何写操作）")
        return

    log_path = f"/tmp/release-all-v{ver}.log"
    if os.path.exists(log_path):
        os.remove(log_path)

    # ① PR 合并
    if args.merge_pr:
        merge_pr(args.merge_pr, args.merge_method,
                 args.message or None, args.wait_ci)

    # ② 发布（线上 + OTA + APK + ZIP + 投放 + 全量校验）
    run(["bash", os.path.join(RELEASE_SKILL, "scripts", "publish.sh"),
         f"--version={ver}", f"--body={args.body}"], cwd=WEB, log_path=log_path)

    # 读取发布元数据
    upd = json.load(open(os.path.join(DIST, "update.json"), encoding="utf-8"))
    stamp = upd.get("releaseDate") or time.strftime("%Y-%m-%d %H:%M:%S")
    n_files = len(upd.get("files", {}))

    # ③ 文档 + 重打 ZIP（保证 ZIP 内含当前版说明）
    if not args.skip_docs:
        print("\n=== 自动更新文档 ===")
        update_release_notes(ver, stamp, args.body)
        update_readmes(ver, stamp)
        run(["bash", os.path.join(RELEASE_SKILL, "scripts", "make-zip.sh"), ver],
            cwd=WEB, log_path=log_path, timeout=420)
        # 文档与 ZIP 变过后重新验收线上
        run(["bash", os.path.join(RELEASE_SKILL, "scripts", "verify-live.sh"), ver],
            cwd=WEB, log_path=log_path, timeout=180)
        run(["python3", os.path.join(RELEASE_SKILL, "scripts", "check-manifest.py"), ver],
            cwd=WEB, log_path=log_path, timeout=180)

    # ④ GitHub 同步 / Release / 校验
    release_url = ""
    if do_github:
        print("\n=== GitHub 同步与 Release ===")
        msg = args.message.strip()
        if not msg:
            first = body_to_markdown(open(args.body, encoding="utf-8").read())[0].lstrip("- ")
            msg = f"v{ver}: {re.sub(r'[*`]', '', first)[:80]}"
        run(["python3", os.path.join(GH_SCRIPTS, "api_sync.py"), "--message", msg],
            cwd=ROOT, log_path=log_path, timeout=420)
        run(["python3", os.path.join(GH_SCRIPTS, "release.py"), "--version", ver],
            cwd=ROOT, log_path=log_path, timeout=600)
        run(["python3", os.path.join(GH_SCRIPTS, "verify.py"), "--version", ver, "--sample", "30"],
            cwd=ROOT, log_path=log_path, timeout=240)
        release_url = f"https://github.com/{OWNER}/{REPO}/releases/tag/v{ver}"
        # 等待 main 的 CI 结果（只汇报，不改变已上线事实）
        try:
            head = gh_api("GET", "/commits/main").get("sha", "")
            deadline = time.time() + max(args.wait_ci, 0)
            while head and time.time() <= deadline:
                runs = gh_api("GET", f"/commits/{head}/check-runs?per_page=50").get("check_runs", [])
                if runs and all(r.get("status") == "completed" for r in runs):
                    concl = [r.get("conclusion") for r in runs]
                    print(f"  main CI：{runs[0].get('name')} = {concl[0]}（{head[:8]}）")
                    break
                time.sleep(10)
            else:
                print("  ⚠ main CI 未在等待时间内完成，可稍后查看 Actions 页面")
        except Exception as e:  # noqa: BLE001
            print(f"  ⚠ 查询 main CI 失败（不影响发布结果）：{e}")

    # ⑤ 汇报
    print("\n" + "=" * 64)
    print(f"✅ 全自动发布完成：v{ver}（{stamp}）")
    print(f"  线上：{SITE_URL}")
    if release_url:
        print(f"  Release：{release_url}")
    print(f"  清单：{n_files} 个文件 · 全量 {sum(v.get('s', 0) for v in upd.get('files', {}).values()) / 1e6:.2f}MB")
    try:
        prev = json.load(open("/tmp/update-prev.json", encoding="utf-8"))
        prev_files = prev.get("files", {})
        cur_files = upd.get("files", {})
        changed = [k for k, v in cur_files.items() if k in prev_files and prev_files[k].get("h") != v.get("h")]
        added = [k for k in cur_files if k not in prev_files]
        deleted = [k for k in prev_files if k not in cur_files]
        downloaded = sum(cur_files[k]["s"] for k in changed + added)
        total = sum(v.get("s", 0) for v in cur_files.values()) or 1
        print(
            f"  OTA 增量：改 {len(changed)} / 新增 {len(added)} / 删除 {len(deleted)}，"
            f"约 {downloaded / 1e6:.2f}MB（全量 {downloaded / total * 100:.1f}%）"
        )
    except Exception:  # noqa: BLE001
        pass
    print(f"  日志：{log_path}")


if __name__ == "__main__":
    main()
