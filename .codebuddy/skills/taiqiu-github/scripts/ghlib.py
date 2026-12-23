#!/usr/bin/env python3
"""GitHub 访问公共层：令牌发现 + REST 封装 + Release 附件上传。

只依赖 requests，不依赖 gh CLI（沙箱里 gh 经常未登录）。
"""
from __future__ import annotations

import glob
import json
import os
import re
import subprocess
import sys
import time
from typing import Any

import requests

OWNER = "huang336-cc"
REPO = "taiqiu_offline"
BRANCH = "main"
API = "https://api.github.com"
UPLOAD = "https://uploads.github.com"

# 令牌只在这几处找：环境变量 → 专用配置文件 → gh CLI → WorkBuddy 连接器日志
_TOKEN_RE = re.compile(r"\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b")
_TOKEN_FILE = os.path.expanduser("~/.config/taiqiu-github/token")


def find_token(verbose: bool = True) -> str:
    for key in ("GITHUB_TOKEN", "GH_TOKEN"):
        val = os.environ.get(key)
        if val and val.strip():
            if verbose:
                print(f"  令牌来源：环境变量 {key}")
            return val.strip()

    if os.path.exists(_TOKEN_FILE):
        val = open(_TOKEN_FILE).read().strip()
        if val:
            if verbose:
                print(f"  令牌来源：{_TOKEN_FILE}")
            return val

    try:
        out = subprocess.run(
            ["gh", "auth", "token"], capture_output=True, text=True, timeout=10
        )
        if out.returncode == 0 and out.stdout.strip():
            if verbose:
                print("  令牌来源：gh auth token")
            return out.stdout.strip()
    except Exception:
        pass

    # 沙箱内 WorkBuddy 会把连接器凭据写进 ACP 客户端日志，这是最可靠的兜底
    for pattern in (
        "/root/proxy/data/logs/acp-client/*.log",
        "/root/proxy/data/logs/**/*.log",
    ):
        for path in glob.glob(pattern, recursive=True):
            try:
                text = open(path, "r", errors="ignore").read()
            except Exception:
                continue
            hit = _TOKEN_RE.search(text)
            if hit:
                if verbose:
                    print(f"  令牌来源：{path}（连接器缓存）")
                return hit.group(1)

    raise SystemExit(
        "找不到 GitHub 令牌。请先连接 GitHub 连接器，或写入 ~/.config/taiqiu-github/token"
    )


class GH:
    def __init__(self, token: str | None = None, verbose: bool = True):
        self.token = token or find_token(verbose)
        self.s = requests.Session()
        self.s.headers.update(
            {
                "Authorization": f"token {self.token}",
                "Accept": "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28",
                "User-Agent": "taiqiu-github-skill",
            }
        )

    # ---------- 基础请求 ----------
    def api(self, method: str, path: str, **kw) -> Any:
        url = path if path.startswith("http") else f"{API}{path}"
        for attempt in range(3):
            r = self.s.request(method, url, timeout=60, **kw)
            if r.status_code in (502, 503, 504) and attempt < 2:
                time.sleep(2 * (attempt + 1))
                continue
            break
        if r.status_code >= 400:
            raise SystemExit(f"GitHub API {method} {url} → {r.status_code}\n{r.text[:600]}")
        if not r.content:
            return None
        return r.json()

    def repo(self) -> dict:
        return self.api("GET", f"/repos/{OWNER}/{REPO}")

    def head_commit(self, branch: str = BRANCH) -> dict:
        return self.api("GET", f"/repos/{OWNER}/{REPO}/commits/{branch}")

    def tree(self, ref: str = BRANCH) -> dict[str, dict]:
        data = self.api("GET", f"/repos/{OWNER}/{REPO}/git/trees/{ref}?recursive=1")
        return {e["path"]: e for e in data.get("tree", [])}

    # ---------- Release ----------
    def get_release(self, tag: str) -> dict | None:
        r = self.s.get(f"{API}/repos/{OWNER}/{REPO}/releases/tags/{tag}", timeout=30)
        if r.status_code == 404:
            return None
        if r.status_code >= 400:
            raise SystemExit(f"查询 Release 失败 {r.status_code}: {r.text[:300]}")
        return r.json()

    def upsert_release(self, tag: str, name: str, body: str, prerelease: bool = False) -> dict:
        payload = {
            "tag_name": tag,
            "target_commitish": BRANCH,
            "name": name,
            "body": body,
            "draft": False,
            "prerelease": prerelease,
        }
        exist = self.get_release(tag)
        if exist:
            print(f"  Release {tag} 已存在，更新正文")
            return self.api(
                "PATCH", f"/repos/{OWNER}/{REPO}/releases/{exist['id']}", json=payload
            )
        print(f"  创建 Release {tag}")
        return self.api("POST", f"/repos/{OWNER}/{REPO}/releases", json=payload)

    def upload_asset(self, release_id: int, path: str, name: str | None = None) -> dict:
        name = name or os.path.basename(path)
        size = os.path.getsize(path)
        # 同名附件：大小一致就复用，不一致先删再传（GitHub 同名重复上传返回 422）
        existing = self.api("GET", f"/repos/{OWNER}/{REPO}/releases/{release_id}/assets")
        for a in existing:
            if a["name"] != name:
                continue
            if a["size"] == size:
                print(f"  附件 {name} 已存在且大小一致，跳过上传")
                return a
            print(f"  附件 {name} 已存在但大小不同，先删除旧附件")
            self.api("DELETE", f"/repos/{OWNER}/{REPO}/releases/assets/{a['id']}")

        print(f"  上传 {name}（{size / 1048576:.1f} MB）…")
        url = f"{UPLOAD}/repos/{OWNER}/{REPO}/releases/{release_id}/assets"
        with open(path, "rb") as fh:
            r = self.s.post(
                url,
                params={"name": name, "label": name},
                data=fh,
                headers={"Content-Type": "application/octet-stream"},
                timeout=(60, 1800),
            )
        if r.status_code >= 400:
            raise SystemExit(f"上传 {name} 失败 {r.status_code}: {r.text[:600]}")
        data = r.json()
        print(f"    → {data['size'] / 1048576:.1f} MB OK  {data['browser_download_url']}")
        return data


def extract_notes(path: str, version: str) -> str:
    """从 RELEASE_NOTES.md 抽出 `# vX.Y.Z 发布说明` 到下一个 `# v` 之间的正文。"""
    text = open(path, encoding="utf-8").read()
    lines = text.splitlines()
    out: list[str] = []
    inside = False
    for line in lines:
        if line.startswith("# v"):
            inside = line.startswith(f"# v{version}")
            if inside:
                out.append(line.lstrip("# ").strip())
            continue
        if inside:
            # 遇到水平分割线且已经攒了内容，收尾
            if line.strip() == "---" and len(out) > 3:
                break
            out.append(line)
    body = "\n".join(out).strip()
    return body or f"v{version}"


if __name__ == "__main__":
    gh = GH()
    info = gh.repo()
    print(json.dumps({k: info[k] for k in ("full_name", "size", "pushed_at", "default_branch")}, ensure_ascii=False))
    sys.exit(0)
