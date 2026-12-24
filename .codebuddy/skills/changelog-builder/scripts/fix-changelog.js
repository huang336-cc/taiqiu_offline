#!/usr/bin/env node
/**
 * 原地修复指定历史版本的履历格式（裸 <p> / 嵌套 <p> -> 规范 <ul><li>）。
 * 同时修复 changelog-data.js 与 index.html 两处，保持时间点不变。
 *
 * 用法：
 *   node fix-changelog.js --version=1.18.10 --body=/tmp/body.txt [--dist=...]
 *
 * body 写法同 add-changelog.js：每行一条要点 / <li> / 纯文本兜底。
 * 若该版本已是列表格式，则跳过（幂等）。
 */
"use strict"

const fs = require("node:fs")
const path = require("node:path")

function arg(name, def) {
  const hit = process.argv.slice(2).find((a) => a === `--${name}` || a.startsWith(`--${name}=`))
  if (!hit) return def
  const i = hit.indexOf("=")
  return i < 0 ? true : hit.slice(i + 1)
}
const REPO_ROOT = path.resolve(__dirname, "../../../..")
const defaultDist = () => {
  for (const base of [path.join(REPO_ROOT, "billiards-cn"), path.join(REPO_ROOT, "dev/source/billiards-cn")]) {
    if (fs.existsSync(base)) return path.join(base, "dist")
  }
  return path.join(REPO_ROOT, "billiards-cn/dist")
}
const DIST = String(arg("dist", process.env.WEB_DIR ? path.join(process.env.WEB_DIR, "dist") : defaultDist()))
const CHANGELOG = path.join(DIST, "changelog-data.js")
const INDEX = path.join(DIST, "index.html")
const version = String(arg("version", ""))
const auto = Boolean(arg("auto", false))
const bodyFile = String(arg("body", ""))
if (!version || (!bodyFile && !auto)) { console.error("用法：node fix-changelog.js --version=1.18.10 [--auto | --body=/tmp/body.txt]"); process.exit(1) }

// --auto：从该版本当前条目的纯文本自动提取为要点（内容不变，只换结构）
let raw = ""
if (auto) {
  const clNow = fs.readFileSync(CHANGELOG, "utf8")
  const re = new RegExp(`<h3>v${version.replace(/\./g,"\\.")} · [^<]*</h3>([\\s\\S]*?)<\\/div>`)
  const m = clNow.match(re)
  if (!m) { console.error(`✗ --auto 找不到 v${version} 条目`); process.exit(1) }
  raw = m[1]
    .replace(/\\n/g, "\n")   // JS 串里的 \n 换行还原
    .replace(/\\"/g, '"')   // 转义引号还原
    .replace(/<[^>]*>/g, "") // 去标签，只留文本
    .trim()
} else {
  raw = fs.readFileSync(bodyFile, "utf8").trim()
}
function stripBlock(s){return s.replace(/<br\s*\/?>/gi," ").replace(/<\/?(?:p|div|span|ul|ol|li|h[1-6])(?:\s[^>]*)?>/gi,"").trim()}
function toItems(s){
  const lis=[...s.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map(m=>stripBlock(m[1])).filter(Boolean)
  if(lis.length) return lis
  const lines=stripBlock(s).split(/\r?\n/).map(l=>l.trim().replace(/^(?:[-*+•]|\d+[.)、])\s*/,"").trim()).filter(Boolean)
  return lines.length?lines:[stripBlock(s)||"（本次更新）"]
}
const items = toItems(raw)
const esc = (s) => s.replace(/\\/g,"\\\\").replace(/"/g,'\\"').replace(/\r?\n/g,"\\n")
const inBody = `<ul class="about-text dim">\n${items.map(x=>`  <li>${x}</li>`).join("\n")}\n</ul>`
const pageBody = items.map(x=>`          <li>${x}</li>`).join("\n")

// ---- 游戏内 ----
let cl = fs.readFileSync(CHANGELOG, "utf8")
// changelog-data.js 里的 HTML 是 JS 字符串，引号是 \" 转义形式，故用 \\?" 兼容
const reG = new RegExp(`(<div class=\\\\?"setting-group\\\\?"><h3>v${version.replace(/\./g,"\\.")} · [^<]*<\\/h3>)([\\s\\S]*?)(<\\/div>)`)
const gm = cl.match(reG)
if (!gm) { console.error(`✗ changelog 找不到 v${version} 条目`); process.exit(1) }
if (/<li[^>]*>[\s\S]*?<\/li>/i.test(gm[2])) {
  console.log(`· changelog v${version} 已是列表，跳过`)
} else {
  cl = cl.replace(reG, "$1" + esc(inBody) + "$3")
  fs.writeFileSync(CHANGELOG, cl)
  console.log(`✓ changelog v${version} 已修为列表（${items.length} 条）`)
}

// ---- 同步 menu.html 内联（v2.6.1 起游戏内履历内联，不再依赖 changelog-data.js） ----
const MENU = path.join(DIST, "menu.html")
if (fs.existsSync(MENU)) {
  const menuRaw = fs.readFileSync(MENU, "utf8")
  const jsonM = cl.match(/window\.__CHANGELOG_HTML\s*=\s*("(?:[^"\\]|\\.)*")/)
  if (jsonM && /<script id="ingameChangelog">[\s\S]*?<\/script>/.test(menuRaw)) {
    const inlineJs = "window.__CHANGELOG_HTML = " + jsonM[1].replace(/<\//g, "<\\/") + ";"
    fs.writeFileSync(
      MENU,
      menuRaw.replace(/<script id="ingameChangelog">[\s\S]*?<\/script>/, () => `<script id="ingameChangelog">${inlineJs}</script>`)
    )
    console.log("✓ menu.html 内联履历已同步")
  }
}

// ---- 发布页 ----
let html = fs.readFileSync(INDEX, "utf8")
const reP = new RegExp(`(<h2>v${version.replace(/\./g,"\\.")} 更新要点<\\/h2>)([\\s\\S]*?)(<\\/div>)`)
const pm = html.match(reP)
if (!pm) { console.error(`✗ index.html 找不到 v${version} 卡片`); process.exit(1) }
if (/<li[^>]*>[\s\S]*?<\/li>/i.test(pm[2])) {
  console.log(`· index.html v${version} 已是列表，跳过`)
} else {
  const ul = `\n        <ul class="log">\n${pageBody}\n        </ul>\n        `
  html = html.replace(reP, "$1" + ul + "$3")
  fs.writeFileSync(INDEX, html)
  console.log(`✓ index.html v${version} 已修为列表（${items.length} 条）`)
}
