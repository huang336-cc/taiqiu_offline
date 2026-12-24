#!/usr/bin/env node
/**
 * v2.6.0：构建体系纳管门禁（第 14 条）。
 *
 * dist 下既有 webpack 多入口产物，也有历史遗留的手写 ES5 脚本与发布期生成数据。
 * v2.6.2 起全部页面脚本已迁入 webpack 多入口（legacy 必须为空），每份 JS 仍在
 * build-scripts-manifest.json 显式登记来源、通过语法检查，且页面无悬空引用。
 *
 * 检查项：
 *   1. dist/**\/*.js 全部在清单中登记来源（webpack / webpackTools / generated / legacy）；
 *   2. 清单中登记的每份文件都存在，且 node --check 语法合法；
 *   3. dist/*.html 中所有本地 <script src> 均指向存在的、已登记的文件；
 *   4. 禁止再次出现已删除的 three.standalone.js。
 */
const fs = require("node:fs")
const path = require("node:path")
const { execFileSync } = require("node:child_process")

const ROOT = path.resolve(__dirname, "..")
const DIST = path.join(ROOT, "dist")
const MANIFEST = path.join(__dirname, "build-scripts-manifest.json")
const FORBIDDEN = "three.standalone.js"

function walk(dir) {
  const out = []
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name)
    if (ent.isDirectory()) out.push(...walk(p))
    else if (ent.name.endsWith(".js")) out.push(path.relative(DIST, p).split(path.sep).join("/"))
  }
  return out
}

const manifest = JSON.parse(fs.readFileSync(MANIFEST, "utf8"))
if (Array.isArray(manifest.legacy) && manifest.legacy.length) {
  fail(`仍有未迁入 webpack 的手写脚本（v2.6.2 起清零）：\n  - ${manifest.legacy.join("\n  - ")}`)
}
const declared = new Map()
for (const [source, list] of Object.entries(manifest)) {
  if (typeof list === "string") continue
  for (const rel of list) {
    if (declared.has(rel)) fail(`清单重复登记：${rel}`)
    declared.set(rel, source)
  }
}

const errors = []
function fail(msg) {
  errors.push(msg)
}

const actual = walk(DIST).sort()
for (const rel of actual) {
  if (rel === FORBIDDEN) fail(`禁止出现已删除的重复库：${FORBIDDEN}`)
  if (!declared.has(rel)) fail(`未登记来源的 dist 脚本：${rel}`)
}
for (const [rel, source] of declared) {
  const abs = path.join(DIST, rel)
  if (!fs.existsSync(abs)) {
    fail(`清单登记的文件不存在（${source}）：${rel}`)
    continue
  }
  try {
    execFileSync(process.execPath, ["--check", abs], { stdio: "pipe" })
  } catch (e) {
    fail(`脚本语法错误（${source}）：${rel} — ${String(e.stderr || e.message).split("\n")[0]}`)
  }
}

const htmlFiles = fs.readdirSync(DIST).filter((f) => f.endsWith(".html"))
let scriptRefs = 0
for (const html of htmlFiles) {
  const content = fs.readFileSync(path.join(DIST, html), "utf8")
  const re = /<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi
  let m
  while ((m = re.exec(content))) {
    const src = m[1].split(/[?#]/)[0]
    if (/^(https?:)?\/\//i.test(src) || src.startsWith("data:")) continue
    scriptRefs++
    const rel = decodeURIComponent(src).replace(/^\.\//, "")
    if (rel === FORBIDDEN) fail(`${html} 仍引用已删除的 ${FORBIDDEN}`)
    if (!fs.existsSync(path.join(DIST, rel))) fail(`${html} 引用了不存在的文件：${src}`)
    else if (!declared.has(rel)) fail(`${html} 引用了未登记来源的脚本：${src}`)
  }
}

if (errors.length) {
  console.error("✗ 构建脚本纳管门禁失败：")
  for (const e of errors) console.error("  -", e)
  process.exit(1)
}
const counts = {}
for (const s of declared.values()) counts[s] = (counts[s] || 0) + 1
console.log(`✓ 构建脚本纳管门禁通过：${actual.length} 份 dist JS、${scriptRefs} 处页面引用`)
console.log("  来源分布：" + Object.entries(counts).map(([k, v]) => `${k}=${v}`).join(", "))
