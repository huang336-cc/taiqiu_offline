#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
v1.18.3 弹窗重写 + 偶发不弹窗修复的静态回归测试。

弹窗是 Android UI，无法在 JVM 里直接实例化渲染，故用源码静态断言把
"对比色 bug / 偶发不弹窗"的根因约束固化下来，防止后续版本回退：

  1. ThemedDialog 必须用 setView 自绘，不得再用系统 setTitle/setMessage/setButton；
  2. 背景与文字色必须来自同一个 Palette 对象（色对同源），五主题浅深配对正确；
  3. 弹窗宽度必须有 dp 上限（小弹窗）；
  4. HotUpdater 不得再有 `if (busy) return;` 吞弹窗；
  5. busy 期间手动检查必须记 pendingManualCheck 并在 finally 补跑。
"""
import re
import sys

BASE = "/workspace/dev/source/billiards-apk/src/com/tailuge/billiards/cn"
def strip_comments(src):
    """去掉 // 行注释与 /* */ 块注释，避免注释里的示例代码触发误报。"""
    src = re.sub(r"/\*.*?\*/", "", src, flags=re.S)
    src = re.sub(r"//[^\n]*", "", src)
    return src


dlg = strip_comments(open(BASE + "/ThemedDialog.java", encoding="utf-8").read())
hot = strip_comments(open(BASE + "/HotUpdater.java", encoding="utf-8").read())

passed = 0
failed = 0


def ok(name, cond, detail=""):
    global passed, failed
    if cond:
        passed += 1
        print("  ✓ " + name + (("  " + detail) if detail else ""))
    else:
        failed += 1
        print("  ✗ " + name + (("  " + detail) if detail else ""))


def section(name):
    print("\n[ " + name + " ]")


section("弹窗自绘（杜绝系统布局色错配）")
ok("用 setView 自绘", "b.setView(content)" in dlg)
ok("不再 setTitle 系统标题", not re.search(r"\bb\.setTitle\(", dlg))
ok("不再 setMessage 系统正文", not re.search(r"\bb\.setMessage\(", dlg))
ok("不再 getButton 系统按钮", "getButton(" not in dlg)
ok("不再找系统 alertTitle id", "alertTitle" not in dlg)
ok("不再找系统 message id", "android.R.id.message" not in dlg)
ok("不再找系统 buttonPanel id", "buttonPanel" not in dlg)

section("色对同源（背景与文字同一 Palette）")
ok("buildContent 接收单一 Palette p", "buildContent(act, p" in dlg)
ok("背景用 p.bgTop/p.bgBottom", "p.bgTop, p.bgBottom" in dlg)
ok("标题色用 p.title", "tv.setTextColor(p.title)" in dlg)
ok("正文色用 p.text", "tv.setTextColor(p.text)" in dlg)
ok("主按钮文字用 p.btnInk", "btn.setTextColor(p.btnInk)" in dlg)
ok("次按钮文字用 p.btnBg", "btn.setTextColor(p.btnBg)" in dlg)
# 五主题浅深配对：ivory/mist 浅底深字；felt/midnight/abyss 深底浅字
def palette_pair(body):
    """返回 (bgTop, text) 两个 ARGB int。"""
    m = re.search(r"(?:new Palette\(\s*)?(0x[0-9A-Fa-f]+),\s*(0x[0-9A-Fa-f]+),\s*(0x[0-9A-Fa-f]+),\s*(0x[0-9A-Fa-f]+),\s*(0x[0-9A-Fa-f]+)", body)
    if not m:
        return None
    return int(m.group(1), 16), int(m.group(5), 16)


def lum(argb):
    r = (argb >> 16) & 0xFF
    g = (argb >> 8) & 0xFF
    b = argb & 0xFF
    return 0.299 * r + 0.587 * g + 0.114 * b


for theme, bg_light in (("felt", False), ("midnight", False), ("abyss", False),
                        ("mist", True), ("ivory", True)):
    if theme == "ivory":
        # ivory 是 paletteFor 末尾的默认 return，取最后一个 new Palette(...)
        blocks = re.findall(r"return new Palette\((.*?)\);", dlg, re.S)
        body = blocks[-1] if blocks else ""
        pair = palette_pair(body)
    else:
        m = re.search(r'if \("' + theme + r'"\.equals\(theme\)\) \{(.*?)\n        \}', dlg, re.S)
        pair = palette_pair(m.group(1)) if m else None
    if not pair:
        ok(theme + " 色板可解析", False)
        continue
    bg, text = pair
    is_light = lum(bg) > 128
    contrast = abs(lum(bg) - lum(text))
    ok(theme + " 底/字深浅相反",
       is_light == bg_light,
       "底亮度 %.0f，期望%s底" % (lum(bg), "浅" if bg_light else "深"))
    ok(theme + " 对比度充足", contrast > 90, "亮度差 %.0f" % contrast)

section("弹窗尺寸（小弹窗）")
ok("宽度有 dp 上限 340", "dp(c, 340)" in dlg)
ok("宽度取屏宽 86%", "screenW * 0.86f" in dlg)
ok("高度按内容自适应", "WRAP_CONTENT" in dlg)
ok("正文可滚动", "new ScrollView(act)" in dlg)

section("去黑边（v1.18.4：清除祖先容器深色背景/投影）")
ok("styleWindow 接收 content 视图", "styleWindow(d, p, act, content)" in dlg)
ok("存在清理祖先容器方法", "stripAncestorChrome(content)" in dlg)
ok("沿祖先链向上遍历", "parent instanceof View" in dlg and "v.getParent()" in dlg)
ok("祖先背景置透明", "setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(0x00000000))" in dlg)
ok("祖先 padding 归零", "v.setPadding(0, 0, 0, 0)" in dlg)
ok("反射关闭 elevation 投影", "getMethod(\"setElevation\", float.class)" in dlg)
ok("三层防护均有 try/catch 兜底", dlg.count("catch (Throwable ignored)") >= 6)

section("偶发不弹窗修复")
ok("showAskDialog 无 busy 拦截",
   not re.search(r"showAskDialog\(.*?\)\s*\{.*?if \(busy\) return;", hot, re.S))
ok("存在 pendingManualCheck 字段", "private volatile boolean pendingManualCheck" in hot)
ok("busy 时记录手动意图", "pendingManualCheck = true;" in hot)
ok("finally 补跑手动检查", "if (pendingManualCheck) {" in hot and "check(true);" in hot)
# 确认 showAskDialog 方法体开头不再有 busy return（精确切片）
m = re.search(r"private void showAskDialog\((.*?)\)\s*\{(.*?)\n    \}", hot, re.S)
body = m.group(2) if m else ""
ok("showAskDialog 方法体无 busy return", "if (busy) return;" not in body)

print("\n" + "=" * 40)
print("通过 %d 项，失败 %d 项" % (passed, failed))
print("=" * 40)
sys.exit(1 if failed else 0)
