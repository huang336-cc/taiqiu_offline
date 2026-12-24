#!/usr/bin/env node
/**
 * 变更履历生成器（唯一入口，强制列表格式）。
 *
 * 设计目的：彻底根治「履历格式反复出错」。旧 add-changelog.js 有个退化分支：
 * body 里没有 <li> 时整段退化成裸 <p>，导致 v1.18.10 / v1.18.8 / 12 条历史履历
 * 变成一坨文字；发布页还被二次包成 <p><p>…</p></p> 的无效嵌套。
 * 本脚本无论输入怎么写，输出恒为规范列表且每条要点带高亮小结：
 *   游戏内当前版本 -> <ul class="about-text dim"><li><b>高亮小结</b>：说明</li>…</ul>
 *   在线完整履历   -> 同上游标追加至 dist/changelog-full.js（全量历史数据）
 *   发布页卡片     -> <ul class="log"><li><b>高亮小结</b>：说明</li>…</ul>
 * 绝不产生裸 <p>。写完自动调用 verify 自检，不合规立即回滚并失败退出。
 *
 * 用法：
 *   node add-changelog.js --version=1.18.11 --body=/tmp/body.txt [--dist=...] [--date=YYYY-MM-DD HH:mm:ss]
 *
 * body 支持（推荐每行一条要点，写成「高亮小结：说明」）：
 *   1) 每行一条：「小结：说明」/ 已带 <b>小结</b>：说明 / 旧式 ◉<b>小结</b>说明
 *   2) <li>要点</li>（可带或不带 <ul>）
 *   3) 纯文本段落（无冒号 = 缺高亮小结，直接报错退出）
 */
"use strict"

const fs = require("node:fs")
const path = require("node:path")
const { execFileSync } = require("node:child_process")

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
const ARCHIVE_PAGE = path.join(DIST, "changelog.html")
const FULL_DATA = path.join(DIST, "changelog-full.js")
const INDEX = path.join(DIST, "index.html")
const MENU = path.join(DIST, "menu.html")
const version = String(arg("version", ""))
const bodyFile = String(arg("body", ""))

if (!version || !bodyFile) {
  console.error("用法：node add-changelog.js --version=1.18.11 --body=/tmp/body.txt")
  process.exit(1)
}
if (!fs.existsSync(bodyFile)) {
  console.error("找不到正文文件：" + bodyFile)
  process.exit(1)
}

// 时间戳：可用 --date 覆盖（修复历史条目时保持原时间）
function pad(n) { return String(n).padStart(2, "0") }
function nowStamp() {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}
const stamp = String(arg("date", nowStamp()))

/** 去掉一层 HTML 标签但保留 <b>/<i> 等内联强调标记。 */
function stripBlockTags(s) {
  return s
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/?(?:p|div|span|ul|ol|li|h[1-6])(?:\s[^>]*)?>/gi, "")
    .trim()
}

/**
 * 把任意 body 归一成要点字符串数组。核心保证：返回数组长度 >= 1。
 */
function toItems(bodyRaw) {
  const s = String(bodyRaw).trim()
  // 1) 先抽 <li>
  const lis = [...s.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)]
    .map((m) => stripBlockTags(m[1])).filter(Boolean)
  if (lis.length) return lis

  // 2) 剥掉所有块级标签，留下纯文本 / 内联标记
  let text = stripBlockTags(s)
  // 3) 按「换行」或「空行」拆，逐行去项目符号
  const lines = text.split(/\r?\n/).map((ln) =>
    ln.trim().replace(/^(?:[-*+•]|\d+[.)、])\s*/, "").trim()
  ).filter(Boolean)
  if (lines.length) return lines

  // 4) 兜底：整段就是一条（绝不返回空数组 → 绝不退化成裸 <p>）
  return [text || "（本次更新）"]
}

/**
 * 把一条要点规范成高亮小结格式：<b>高亮小结</b>：说明。
 * 接受：已合规的 / <b>标题</b>无冒号 / ◉<b>标题</b>说明 / 纯文本「小结：说明」。
 * 缺小结或小结过长直接抛错，避免不合格内容进入产物。
 */
function normalizeHighlight(raw) {
  let s = String(raw).trim()
  s = s.replace(/^[^\w<\u4e00-\u9fff]+/u, "").trim() // 去掉前导装饰符号（◉ ⚙ ✓ ▤ 等）
  let m = s.match(/^<span[^>]*>[\s\S]*?<\/span>\s*([\s\S]*)$/)
  if (m) s = m[1].trim()
  m = s.match(/^<(b|strong)>([\s\S]+?)<\/\1>\s*[:：]?\s*([\s\S]*)$/)
  if (m) {
    const sm = m[2].replace(/<[^>]+>/g, "").trim()
    const rest = m[3].replace(/^[：:。.\s]+/, "").trim()
    if (!sm) throw new Error("高亮小结为空")
    if (sm.length > 30) throw new Error(`高亮小结过长（${sm.length} 字，应 ≤30）：${sm}`)
    if (!rest) throw new Error("缺少说明文字")
    return `<b>${m[2].trim()}</b>：${rest}`
  }
  const idx = s.search(/[：:]/)
  if (idx > 0) {
    const smRaw = s.slice(0, idx).trim()
    const sm = smRaw.replace(/<[^>]+>/g, "").trim()
    const rest = s.slice(idx + 1).trim()
    if (!sm) throw new Error("高亮小结为空")
    if (sm.length > 30) throw new Error(`高亮小结过长（${sm.length} 字，应 ≤30）：${sm}`)
    if (!rest) throw new Error("缺少说明文字")
    return `<b>${smRaw}</b>：${rest}`
  }
  throw new Error("缺少高亮小结，请把每条要点写成「高亮小结：说明」")
}

let items
try {
  items = toItems(fs.readFileSync(bodyFile, "utf8")).map(normalizeHighlight)
} catch (e) {
  console.error("✗ 文案格式不合规：" + e.message)
  process.exit(1)
}
if (!items.length) { console.error("无法从 body 解析出任何要点"); process.exit(1) }

// 游戏内履历：恒为 <ul><li>
const liHtml = (cls) => `<ul class="${cls}">\n${items.map((x) => `  <li>${x}</li>`).join("\n")}\n</ul>`
const ingameBody = liHtml("about-text dim")
// 发布页卡片：恒为 <ul class="log">
const pageBody = liHtml("log")

const backup = {}
backup.changelog = fs.readFileSync(CHANGELOG, "utf8")
backup.full = fs.readFileSync(FULL_DATA, "utf8")
backup.archive = fs.readFileSync(ARCHIVE_PAGE, "utf8")
backup.index = fs.readFileSync(INDEX, "utf8")
backup.menu = fs.readFileSync(MENU, "utf8")

function fail(msg) {
  fs.writeFileSync(CHANGELOG, backup.changelog)
  fs.writeFileSync(FULL_DATA, backup.full)
  fs.writeFileSync(ARCHIVE_PAGE, backup.archive)
  fs.writeFileSync(INDEX, backup.index)
  fs.writeFileSync(MENU, backup.menu)
  console.error("✗ 写入失败并已回滚：" + msg)
  process.exit(1)
}

// ---------- 1. 游戏内仅当前版本 + 在线完整履历数据 ----------
// v2.4.9：游戏内 changelog-data.js 每版覆盖为「仅当前版本」（约 1KB）；
// v2.4.10：在线页改为轻量骨架 + changelog-full.js 全量数据（虚拟滚动按需挂载），
//          每次发布继续把新条目追加进 changelog-full.js。
const entry =
  `<div class="setting-group"><h3>v${version} · ${stamp}</h3>` + ingameBody + `</div>`
fs.writeFileSync(CHANGELOG, "window.__CHANGELOG_HTML = " + JSON.stringify(entry) + ";\n")
console.log(`✓ changelog-data.js：仅保留 v${version}（${items.length} 条要点，约 ${fs.statSync(CHANGELOG).size}B）`)

// v2.6.1：游戏内履历内联进 menu.html。
// 背景：v2.6.0 把 changelog-data.js 划为「发布页资源」不再进 OTA/APK 白名单，
// 而游戏内仍懒加载它 → 旧安装包里的旧副本（如 v2.5.6）会长期生效且不随升级更新。
// 内联后履历数据随 menu.html 一起走 OTA（menu.html 已在清单内），升级即刷新。
const INLINE_ID = "ingameChangelog"
const inlineJs = "window.__CHANGELOG_HTML = " + JSON.stringify(entry).replace(/<\//g, "<\\/") + ";"
const inlineBlockRe = new RegExp(`<script id="${INLINE_ID}">[\\s\\S]*?<\\/script>`)
let menuHtml = backup.menu
if (inlineBlockRe.test(menuHtml)) {
  menuHtml = menuHtml.replace(inlineBlockRe, () => `<script id="${INLINE_ID}">${inlineJs}</script>`)
} else {
  const verRe = /<script>\s*window\.__BILLIARDS_VERSION__ = "[^"]+";\s*<\/script>/
  const anchor = menuHtml.match(verRe)
  if (!anchor) fail("menu.html 里找不到 __BILLIARDS_VERSION__ 内联脚本锚点")
  const at = anchor.index + anchor[0].length
  menuHtml = menuHtml.slice(0, at) + `\n    <script id="${INLINE_ID}">${inlineJs}</script>` + menuHtml.slice(at)
}
fs.writeFileSync(MENU, menuHtml)
console.log(`✓ menu.html：已内联当前版本履历（${items.length} 条要点，约 ${Buffer.byteLength(inlineJs)}B，随 OTA/APK 更新）`)

let full = backup.full
if (full.includes(`v${version} ·`)) {
  console.log(`· changelog-full.js：v${version} 已存在，跳过`)
} else {
  const marker = 'window.__FULL_CHANGELOG_HTML = "'
  const at = full.indexOf(marker)
  if (at < 0) fail("changelog-full.js 里找不到 __FULL_CHANGELOG_HTML")
  const escaped = JSON.stringify(entry).slice(1, -1)
  full = full.slice(0, at + marker.length) + escaped + full.slice(at + marker.length)
  fs.writeFileSync(FULL_DATA, full)
  console.log(`✓ changelog-full.js：已追加 v${version}（${items.length} 条要点，完整历史）`)
}
if (!backup.archive.includes("changelog-app.js")) {
  fail("changelog.html 缺少轻量骨架脚本引用")
}

// ---------- 2. 发布页卡片 ----------
let html = fs.readFileSync(INDEX, "utf8")
if (html.includes(`v${version} 更新要点`)) {
  console.log(`· index.html：v${version} 卡片已存在，跳过`)
} else {
  const card = `      <div class="card">\n        <h2>v${version} 更新要点</h2>\n        <span class="ver-time">${stamp}</span>\n${pageBody.split("\n").map((l) => "        " + l).join("\n")}\n      </div>\n\n`
  const m = html.match(/[ \t]*<div class="card">\s*\n\s*<h2>v[0-9]/)
  if (!m) fail("index.html 里找不到版本卡片锚点")
  html = html.slice(0, m.index) + card + html.slice(m.index)
  fs.writeFileSync(INDEX, html)
  console.log(`✓ index.html：已插入 v${version} 卡片（${items.length} 条要点，列表格式）`)
}

// ---------- 2.5 履历完整保留 ----------
// 完整历史一版不少：游戏内只放当前版本，全量归档放在线页的 changelog-full.js，
// 发布时同步追加；不再裁剪历史、不再旁路写入 docs 归档页。

// ---------- 3. 写入后强校验（含本次版本） ----------
try {
  const verify = path.join(__dirname, "verify-changelog.js")
  execFileSync(process.execPath, [verify, "--dist=" + DIST, "--since=1.14.0"], { stdio: "inherit" })
  console.log(`✓ 自检通过：v${version} 及近期所有版本均为规范列表格式`)
} catch (e) {
  fail("写入后校验未通过")
}
