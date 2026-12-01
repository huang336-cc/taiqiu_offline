#!/usr/bin/env python3
"""
OTA 免重装护栏守护脚本 —— 发布前强制校验。

规则（见 PUBLISH_RULES.md「永久免重装护栏」）：
  1. 本次 diff 若改动了 Java 壳文件 → minShell 必须上调，否则老壳用户会拿到
     不匹配的前端，功能异常 —— 判定失败，需显式上调 minShell。
  2. 若只有前端(src/*.ts / dist/*)改动 → minShell 必须保持不变（禁止误上调
     导致全体用户白重装一次）。
  3. minShell 上调必须伴随新 APK 产物。

由于项目无 git，基线由 _backup/ 或用户传入的基线目录提供。

用法：
  python3 tools/check-ota-guardrail.py <基线源码根> <当前源码根> <当前update.json>
例：
  python3 tools/check-ota-guardrail.py \
    /workspace/dev/source/_backup/src-pre-refactor-xxx \
    /workspace/dev/source \
    /workspace/dev/source/billiards-cn/dist/update.json
"""
import sys
import os
import json
import hashlib
from pathlib import Path

JAVA_SUFFIX = ".java"

def file_hash(p):
    return hashlib.sha1(Path(p).read_bytes()).hexdigest() if Path(p).exists() else None

def collect_java(root):
    """收集 root 下所有 java 文件，key 为相对 root 的路径（如 com/tailuge/x.java）。

    调用方应传入「包含 com/ 的 Java 源码根」，例如：
      基线：_backup/xxx/java-baseline
      当前：billiards-apk/src
    两者对齐，避免把 renderstub/tools 等非壳代码算进来。
    """
    out = {}
    for jf in Path(root).rglob("*" + JAVA_SUFFIX):
        out[str(jf.relative_to(root))] = file_hash(jf)
    return out

def version_tuple(v):
    try:
        return tuple(int(x) for x in v.split("."))
    except Exception:
        return (0,)

def main():
    if len(sys.argv) < 4:
        print(__doc__)
        sys.exit(2)
    base_root, cur_root, update_json = sys.argv[1], sys.argv[2], sys.argv[3]

    base_java = collect_java(base_root)
    cur_java = collect_java(cur_root)

    changed = []
    for rel, h in cur_java.items():
        if base_java.get(rel) != h:
            changed.append(rel)
    for rel in base_java:
        if rel not in cur_java:
            changed.append(rel + " (deleted)")

    data = json.loads(Path(update_json).read_text(encoding="utf-8"))
    min_shell = data.get("minShell", "")

    # 读基线 minShell（基线目录下 minShell.baseline），用于判定是否上调
    base_ms_path = Path(base_root) / "minShell.baseline"
    base_min_shell = base_ms_path.read_text(encoding="utf-8").strip() if base_ms_path.exists() else ""

    print("=" * 60)
    print("OTA 免重装护栏检查")
    print("=" * 60)
    print(f"基线 minShell = {base_min_shell or '(未知)'}")
    print(f"当前 minShell = {min_shell or '(空)'}")
    print(f"Java 壳改动文件数 = {len(changed)}")
    for c in changed:
        print("  -", c)

    ok = True
    raised = bool(base_min_shell and version_tuple(min_shell) > version_tuple(base_min_shell))
    if changed:
        print("\n[警告] 检测到 Java 壳改动。发布必须满足：")
        print("   1) 有明确的壳级 bug 单号/问题描述")
        print("   2) minShell 已上调到新 APK 版本号")
        print("   3) OtaTest 全绿 + 新 APK 已同步下载目录")
        if not min_shell:
            print("[失败] minShell 为空，无法保证老壳兼容。")
            ok = False
        elif base_min_shell and not raised:
            print(f"[失败] Java 壳已改但 minShell 仍为 {min_shell}，未相对基线 {base_min_shell} 上调 —— "
                  "老壳用户将拿到不匹配的前端，功能异常。必须上调 minShell 或撤销 Java 改动。")
            ok = False
        else:
            print(f"[提示] minShell 已上调到 {min_shell}，请人工确认它等于新 APK 版本号，"
                  "且新 APK 已同步到下载目录。")
    else:
        print("\n[信息] Java 壳零改动 → minShell 必须维持不变，用户免重装。")
        if base_min_shell and raised:
            print(f"[失败] 仅有前端改动却把 minShell 从 {base_min_shell} 上调到 {min_shell} —— "
                  "会导致全体用户白重装一次。必须改回基线值。")
            ok = False
        else:
            print(f"[通过] minShell 维持 {min_shell or '(空)'}，本次为纯前端迭代，符合要求。")

    print("\n结论:", "通过 ✓" if ok else "失败 ✗")
    sys.exit(0 if ok else 1)

if __name__ == "__main__":
    main()
