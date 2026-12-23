#!/usr/bin/env python3
"""preflight 用：确认令牌可用、仓库可达。"""
import sys

from ghlib import GH


def main() -> int:
    try:
        info = GH().repo()
    except SystemExit as e:
        print(f"  BAD {e}")
        return 1
    print(f"  OK  令牌可用，仓库 {info['full_name']} / {info['size']}KB / pushed {info['pushed_at']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
