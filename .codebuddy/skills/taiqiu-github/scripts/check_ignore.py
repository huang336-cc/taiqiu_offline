#!/usr/bin/env python3
"""preflight 用：确认远端 .gitignore 已挡住二进制产物。"""
import sys

from ghlib import GH, OWNER, REPO

REQUIRED = ("*.apk", "release-*.zip", "*.keystore")


def main() -> int:
    gh = GH(verbose=False)
    r = gh.s.get(
        f"https://api.github.com/repos/{OWNER}/{REPO}/contents/.gitignore",
        headers={"Accept": "application/vnd.github.raw"},
        timeout=30,
    )
    text = r.text if r.status_code == 200 else ""
    miss = [p for p in REQUIRED if p not in text]
    for p in REQUIRED:
        print(f"  {'BAD' if p in miss else 'OK '} .gitignore 含 {p}")
    return 1 if miss else 0


if __name__ == "__main__":
    sys.exit(main())
