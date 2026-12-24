#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
OTA 清单全量一致性检查（发布后必跑）。

抓的是"清单条目 ↔ 实际文件"脱节 —— 这正是以下事故的共同根因：
  - v1.23.40 幽灵条目：清单里有 _scoretest.html，线上/本地都没有 → HTTP 404
  - size header mismatch：清单记的 size/hash 与实际文件不一致

检查项：
  A. 线上 update.json 与本地版本一致
  B. 清单每个条目在本地 dist 存在，且 size / sha1 与清单完全一致
  C. 线上每个条目都可访问（HTTP 200），不是 404
  D. 清单里没有下划线 "_" 开头的临时/测试文件（这类是幽灵条目高发区）
  E. 本地 dist 里应入清单的文件都进了清单（防止漏收，新装用户下不到）

用法：python3 check-manifest.py [X.Y.Z]
  VER 可选；给了就校验清单版本必须等于它。
退出码：0 全过；1 有失败（禁止发布）。
"""
import sys, os, json, hashlib, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor, as_completed

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../.."))
HOST = os.environ.get("HOST", "https://a7b9dc0cd0da80587.app.workbuddy.host")
SC = os.environ.get("SHARECODE", "I67DJCFW6E")
_web = os.environ.get("WEB_DIR") or next(
    (p for p in (os.path.join(REPO_ROOT, "billiards-cn"), os.path.join(REPO_ROOT, "dev/source/billiards-cn"))
     if os.path.isdir(p)),
    os.path.join(REPO_ROOT, "billiards-cn"),
)
DIST = os.path.join(_web, "dist")
MANIFEST = os.path.join(DIST, "update.json")
VER = sys.argv[1] if len(sys.argv) > 1 else ""

# 与 make-ota.js 保持一致
EXCLUDE_EXT = {".apk", ".zip", ".tar", ".gz", ".bundle", ".map", ".idsig"}
EXCLUDE_NAME = {"update.json", "ota-base.json", ".DS_Store", "Thumbs.db"}
# 与 make-ota.js 同步：在线下载页/履历页/预览图不进 OTA 清单
EXCLUDE_ROOT_FILES = {
    "index.html", "changelog.html", "preview-render.html",
    "changelog-app.js", "changelog-data.js", "changelog-full.js",
    "previews-compare-v1.4.4.jpg", "share-qr.png",
}
EXCLUDE_DIRS = {"previews"}

OK = "\033[32m✓\033[0m"
BAD = "\033[31m✗\033[0m"
passed = 0
failed = 0


def ok(label, msg=""):
    global passed
    print(f"  {OK} {label:<44} {msg}")
    passed += 1


def bad(label, msg=""):
    global failed
    print(f"  {BAD} {label:<44} {msg}")
    failed += 1


def http_head(path):
    """返回 HTTP 状态码；异常返回 0。"""
    url = f"{HOST}/{path}?sharecode={SC}"
    req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code
    except Exception:
        return 0


def sha1(path):
    h = hashlib.sha1()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def should_be_in_manifest(rel, abs_path):
    """复刻 make-ota.js 的纳入规则。"""
    if os.path.basename(abs_path) in EXCLUDE_NAME:
        return False
    if os.path.splitext(abs_path)[1].lower() in EXCLUDE_EXT:
        return False
    if rel.split("/")[0] in EXCLUDE_DIRS:
        return False
    if "/" not in rel and rel in EXCLUDE_ROOT_FILES:
        return False
    if rel.startswith("."):
        return False
    if os.path.basename(abs_path).startswith("_"):
        return False
    return True


def main():
    if not os.path.isfile(MANIFEST):
        bad("本地清单存在", f"找不到 {MANIFEST}")
        return finish()

    # 拉线上清单
    req = urllib.request.Request(
        f"{HOST}/update.json?sharecode={SC}",
        headers={"User-Agent": "Mozilla/5.0"},
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            online = json.loads(r.read().decode("utf-8", "ignore"))
    except Exception as e:
        bad("线上清单可读", str(e))
        return finish()
    local = json.load(open(MANIFEST, encoding="utf-8"))

    online_files = online.get("files", {})
    local_files = local.get("files", {})

    print("=== A. 线上 / 本地清单一致 ===")
    if online.get("version") == local.get("version"):
        ok("清单版本一致", f"v{online.get('version')}")
    else:
        bad("清单版本一致", f"线上 {online.get('version')} ≠ 本地 {local.get('version')}")

    if VER and online.get("version") != VER:
        bad("清单版本符合预期", f"线上 {online.get('version')}，期望 {VER}")
    elif VER:
        ok("清单版本符合预期", VER)

    if online_files == local_files:
        ok("文件表一致", f"{len(online_files)} 条目")
    else:
        only_online = set(online_files) - set(local_files)
        only_local = set(local_files) - set(online_files)
        diff = [p for p in set(online_files) & set(local_files)
                if online_files[p] != local_files[p]]
        bad("文件表一致",
            f"仅线上 {list(only_online)[:3]} / 仅本地 {list(only_local)[:3]} / 元数据不同 {diff[:3]}")
        # 后续检查以线上清单为准（客户端实际拉的就是它）
    files = online_files

    print("=== B. 清单条目 ↔ 本地文件（size / sha1 全量）===")
    # 本地文件缺失或哈希不符 = 幽灵条目/脱节，正是 404 与 size mismatch 的根源
    problems = []
    for rel, meta in files.items():
        fp = os.path.join(DIST, rel)
        if not os.path.isfile(fp):
            problems.append((rel, "本地缺失"))
            continue
        st = os.stat(fp)
        if st.st_size != meta.get("s"):
            problems.append((rel, f"size {st.st_size}≠{meta.get('s')}"))
            continue
        if sha1(fp) != meta.get("h"):
            problems.append((rel, "sha1 不符"))
    if not problems:
        ok("全量本地校验", f"{len(files)} 条目均存在且大小/哈希一致")
    else:
        for rel, why in problems[:8]:
            bad(f"本地校验 {rel}", why)
        if len(problems) > 8:
            print(f"        … 另有 {len(problems)-8} 条异常")

    print("=== C. 线上条目可达性（全量 HEAD）===")
    # 清单里有、线上 404 —— 客户端 OTA 会直接报 HTTP 404
    dead = []
    with ThreadPoolExecutor(max_workers=16) as ex:
        futs = {ex.submit(http_head, rel): rel for rel in files}
        for fut in as_completed(futs):
            rel = futs[fut]
            code = fut.result()
            if code != 200:
                dead.append((rel, code))
    if not dead:
        ok("全量线上可达", f"{len(files)} 条目均 HTTP 200")
    else:
        for rel, code in sorted(dead)[:8]:
            bad(f"线上可达 {rel}", f"HTTP {code}")
        if len(dead) > 8:
            print(f"        … 另有 {len(dead)-8} 条不可达")

    print("=== D. 幽灵高发区：下划线临时文件 ===")
    ghosts = [p for p in files if os.path.basename(p).startswith("_")]
    if not ghosts:
        ok("无下划线临时条目", "清单干净")
    else:
        bad("无下划线临时条目", f"发现 {ghosts}")

    print("=== E. 本地文件是否漏收进清单 ===")
    missing = []
    for root, dirs, names in os.walk(DIST):
        # 排除目录
        dirs[:] = [d for d in dirs if d not in ("node_modules", ".git")]
        for name in names:
            abs_path = os.path.join(root, name)
            rel = os.path.relpath(abs_path, DIST).replace(os.sep, "/")
            if not should_be_in_manifest(rel, abs_path):
                continue
            if os.path.getsize(abs_path) == 0:
                continue
            if rel not in files:
                missing.append(rel)
    if not missing:
        ok("无漏收文件", "本地应入清单文件均已收录")
    else:
        bad("无漏收文件", f"漏收 {missing[:8]}")

    return finish()


def finish():
    print()
    print("-" * 56)
    print(f"通过 {passed} 项，失败 {failed} 项")
    if failed == 0:
        print("清单全量一致性校验通过。")
        return 0
    print("清单存在不一致，禁止发布 / 需修复后重发！")
    return 1


if __name__ == "__main__":
    sys.exit(main())
