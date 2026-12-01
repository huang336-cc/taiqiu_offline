#!/usr/bin/env python3
"""
顶层符号依赖分析器 —— 为 TS 大文件拆分找安全切口。

思路：把每个 .ts 文件的顶层 function / const / interface / type 当作节点，
扫描每个函数体的标识符引用，构建 "定义 -> 依赖了哪些同级符号" 的有向图。
- 入度(in)=0 且 只依赖叶子符号的函数群 = 最安全的抽取候选（叶子群）
- 被大量符号依赖的 = 枢纽（不宜单独抽走，或需一并复制）

输出：每个文件的符号表 + 每个符号的 in/out 度 + 建议的抽取簇。

用法: python3 tools/analyze-symbols.py src/view/cuetexturefactory.ts [more.ts...]
"""
import re
import sys
from pathlib import Path

TOPDEF = re.compile(
    r'^(?:export\s+)?(?:async\s+)?(?:function|const|let|var|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)',
    re.M,
)
# 顶层 const 可能是解构/多声明，这里只抓简单标识符定义

def analyze(path):
    src = Path(path).read_text(encoding="utf-8")
    lines = src.splitlines()
    # 找每个顶层定义的起始行
    defs = []
    for i, ln in enumerate(lines):
        m = TOPDEF.match(ln)
        if m:
            defs.append((m.group(1), i))
    names = [d[0] for d in defs]
    name_set = set(names)
    # 每个定义的body范围 = 从起始行到下一个定义前
    bodies = {}
    for idx, (name, start) in enumerate(defs):
        end = defs[idx + 1][1] if idx + 1 < len(defs) else len(lines)
        bodies[name] = "\n".join(lines[start:end])

    # 依赖：符号 A 的 body 里引用了哪些其他符号名（用词边界）
    deps = {}
    for name in names:
        body = bodies[name]
        d = set()
        for other in names:
            if other == name:
                continue
            if re.search(r'\b' + re.escape(other) + r'\b', body):
                d.add(other)
        deps[name] = d

    # 入度：被谁依赖
    indeg = {n: 0 for n in names}
    for a in names:
        for b in deps[a]:
            indeg[b] += 1

    return names, deps, indeg, len(lines)


def main():
    for path in sys.argv[1:]:
        names, deps, indeg, total = analyze(path)
        print("=" * 70)
        print(f"{path}  ({total} 行, {len(names)} 个顶层符号)")
        print("=" * 70)
        # 枢纽（入度 >= 5）
        hubs = sorted([(n, indeg[n]) for n in names if indeg[n] >= 5], key=lambda x: -x[1])
        print(f"\n[枢纽符号 in>=5] 共 {len(hubs)}：")
        for n, d in hubs:
            print(f"  in={d:2d}  {n}")
        # 叶子/低耦合（入度<=1）且依赖数量<=3：安全抽取候选
        safe = sorted([n for n in names if indeg[n] <= 1 and len(deps[n]) <= 3])
        print(f"\n[安全抽取候选 in<=1 且 out<=3] 共 {len(safe)}：")
        for n in safe:
            print(f"  in={indeg[n]} out={len(deps[n])}  {n}  -> {sorted(deps[n])[:5]}")
        print()


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    main()
