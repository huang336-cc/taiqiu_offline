#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
v1.18.6 力度条主题同步的静态回归测试。

把"力度条必须随主题走、不得硬编码橙红"固化下来，防止后续版本回退
（旧版 .power-fill 是 #ffb84a→#ec2a2a 固定橙红，三主题一律浅黄轨道，
与 felt/midnight 的深色语言脱节）。
"""
import re
import sys

BASE = "/workspace/dev/source/billiards-cn/dist/css"
tok = open(BASE + "/theme-tokens.css", encoding="utf-8").read()
theme = open(BASE + "/ui-theme-play.css", encoding="utf-8").read()

passed = failed = 0

def ok(name, cond, detail=""):
    global passed, failed
    if cond:
        passed += 1; print("  ✓ " + name + (("  " + detail) if detail else ""))
    else:
        failed += 1; print("  ✗ " + name + (("  " + detail) if detail else ""))

def section(n): print("\n[ " + n + " ]")

section("主题 token 定义（三主题各一组 power 渐变）")
for t in ("ivory", "felt", "midnight"):
    m = re.search(r'html\[data-ui-theme="' + t + r'"\] \{(.*?)\n\}', tok, re.S)
    body = m.group(1) if m else ""
    for key in ("--power-fill-1", "--power-fill-2", "--power-fill-3", "--power-fill-4", "--power-glow", "--power-track-1", "--power-track-2"):
        ok(t + " 定义 " + key, key + ":" in body)

section("主题 token 值正确派生")
# ivory 黄铜、felt 黄铜、midnight 紫：抓各主题 --power-fill-2 主色
def power2(t):
    m = re.search(r'html\[data-ui-theme="' + t + r'"\] \{(.*?)\n\}', tok, re.S)
    b = m.group(1) if m else ""
    c = re.search(r'--power-fill-2:\s*(#[0-9A-Fa-f]{6})', b)
    return c.group(1).lower() if c else ""
ok("ivory 主色为黄铜金", power2("ivory") == "#a8813a", power2("ivory"))
ok("felt 主色为黄铜金", power2("felt") == "#d9b264", power2("felt"))
ok("midnight 主色为电光紫", power2("midnight") == "#8b72ff", power2("midnight"))

section("力度条覆盖走 token（ui-theme-play.css）")
ok(".power-fill 背景用 4 段 power token",
   all("--power-fill-%d" % i in theme for i in (1, 2, 3, 4)))
ok(".power-fill 发光用 --power-glow", "--power-glow" in theme)
ok(".power-track 用主题轨道 token", "--power-track-1" in theme and "--power-track-2" in theme)
ok(".power-ball 外环用 --power-ball-ring", "--power-ball-ring" in theme)
ok("覆盖选择器带 html body 高特异性", "html body .bb-seg-power .power-fill" in theme)

section("禁止硬编码旧橙红/浅黄（防回退）")
# 在力度条覆盖段内不得再出现旧橙红字面量
seg = theme[theme.find("html body .bb-seg-power .power-track"):theme.find("⑤ 细微瞄准条")]
for bad in ("#ffb84a", "#ff8a3a", "#ff5a3a", "#ec2a2a", "#ffe6c2", "#f0c584"):
    ok("覆盖段无旧色 " + bad, bad not in seg)

print("\n" + "=" * 40)
print("通过 %d 项，失败 %d 项" % (passed, failed))
print("=" * 40)
sys.exit(1 if failed else 0)
