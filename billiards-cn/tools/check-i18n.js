#!/usr/bin/env node
/**
 * v2.6.0：i18n 门禁。
 * 1. 词典与 localize 实现只允许存在一份（dist/js/i18n.js）；
 * 2. t(key, lang, scope) 动态翻译入口必须存在；
 * 3. 三个页面的静态中文文本节点与 title/aria-label/placeholder/alt 属性
 *    必须全部命中对应 scope 的词典（空白归一化比较，防止硬编码中文漏翻）。
 */
const fs = require("fs")
const path = require("path")
const vm = require("vm")

const root = path.resolve(__dirname, "..")
const pages = [
  ["dist/menu.html", "menu"],
  ["dist/help.html", "help"],
  ["dist/play.html", "play"],
]
const norm = (s) => s.replace(/\s+/g, " ").trim()

const failures = []
const ctx = { window: {}, localStorage: { getItem: () => null }, NodeFilter: { SHOW_TEXT: 4 } }
ctx.globalThis = ctx.window
vm.runInNewContext(fs.readFileSync(path.join(root, "dist/js/i18n.js"), "utf8"), ctx)
const I = ctx.window.BilliardsI18n
if (!I || typeof I.t !== "function" || typeof I.localize !== "function") {
  failures.push("dist/js/i18n.js 缺少 t() 或 localize() 入口")
}

// 唯一词典源：其它脚本不得再定义 var TX = { / var I18N = {
for (const rel of ["dist/menu-cn.js", "dist/help-cn.js", "dist/play.html"]) {
  const s = fs.readFileSync(path.join(root, rel), "utf8")
  if (/\bvar\s+(?:TX|I18N)\s*=\s*\{/.test(s)) {
    failures.push(`${rel} 仍包含本地词典定义（应统一使用 js/i18n.js）`)
  }
}

// 预建归一化词典索引
const dictIndex = {}
for (const [, scope] of pages) {
  const d = I.dict(scope)
  const idx = Object.create(null)
  for (const k of Object.keys(d)) idx[norm(k)] = d[k]
  dictIndex[scope] = idx
}

for (const [rel, scope] of pages) {
  const html = fs
    .readFileSync(path.join(root, rel), "utf8")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<style[\s\S]*?<\/style>/g, "")
  const strings = new Set()
  for (const m of html.matchAll(/>([^<>]*[\u4e00-\u9fff][^<>]*)</g)) strings.add(m[1].trim())
  for (const m of html.matchAll(/(?:title|aria-label|placeholder|alt)="([^"]*[\u4e00-\u9fff][^"]*)"/g)) {
    strings.add(m[1].trim())
  }
  const missing = [...strings].filter((s) => norm(s) && dictIndex[scope][norm(s)] == null)
  if (missing.length) {
    failures.push(`${rel} (${scope}) 有 ${missing.length} 条未翻译中文：${missing.slice(0, 5).join(" | ")}`)
  } else {
    console.log(`  ✓ ${rel} (${scope}) 静态中文 ${strings.size} 条全部命中词典`)
  }
}

if (failures.length) {
  for (const f of failures) console.error("  ✗ " + f)
  process.exit(1)
}
console.log("✓ i18n 门禁通过：单一份词典 + t() 入口 + 静态中文零硬编码")
