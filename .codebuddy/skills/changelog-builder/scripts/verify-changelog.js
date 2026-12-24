#!/usr/bin/env node
/**
 * 变更履历强校验器 —— 构建流程的「硬门禁」。
 *
 * 校验四处产物格式一致且合规（v2.4.10 起）：
 *   dist/changelog-data.js   —— 仅当前版本（游戏内就地展开）
 *   dist/changelog-full.js   —— 在线完整履历数据（全量历史）
 *   dist/changelog.html      —— 在线轻量骨架（虚拟滚动 + 折叠 + 搜索）
 *   dist/index.html          —— 发布页版本卡片
 *
 * 合规标准（近期版本，默认 since=1.14.0）：
 *   ✓ 游戏内： <ul class="about-text dim"><li>…</li>…</ul>
 *   ✓ 发布页： <ul class="log"><li>…</li>…</ul>
 *   ✓ 每条要点必须是高亮小结格式：<li><b>高亮小结</b>：说明文字</li>
 *       · 必须以 <b>…</b> 开头，紧跟中文冒号（或英文冒号）
 *       · 小结文字 1~30 字，说明文字非空
 *   ✗ 裸 <p class="about-text dim">…</p>          （格式塌缩）
 *   ✗ <p><p>…</p></p>                              （无效嵌套）
 *   ✗ 有 <ul> 但无 <li> / 空列表
 *   ✗ <li> 缺少 <b>高亮小结</b>： 前缀 / 小结为空或过长 / 无说明
 *
 * 低于 since 的历史条目只报 warn 不 fail（历史遗留豁免，避免一次性大改）。
 * 退出码：0 = 全部通过；1 = 存在不合规近期条目。
 *
 * 用法：
 *   node verify-changelog.js [--dist=...] [--since=1.14.0]
 */
"use strict"

const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")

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
const SINCE = String(arg("since", "1.14.0"))
const CHANGELOG = path.join(DIST, "changelog-data.js")
const FULL_DATA = path.join(DIST, "changelog-full.js")
const ARCHIVE_PAGE = path.join(DIST, "changelog.html")
const INDEX = path.join(DIST, "index.html")

function cmpVer(a, b) {
  const pa = String(a).split(".").map(Number)
  const pb = String(b).split(".").map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0)
    if (d) return d
  }
  return 0
}

let failed = 0
let warned = 0
let checked = 0

/** 校验单条 <li> 是否为高亮小结格式：<b>小结</b>：说明 */
function checkHighlight(li) {
  const t = li.trim()
  const m = t.match(/^<b>([\s\S]+?)<\/b>\s*[:：]\s*([\s\S]*)$/)
  if (!m) return "缺少 <b>高亮小结</b>："
  const sm = m[1].replace(/<[^>]+>/g, "").trim()
  const rest = m[2].replace(/<[^>]+>/g, "").trim()
  if (!sm) return "高亮小结为空"
  if (sm.length > 30) return `高亮小结过长（${sm.length} 字，应 ≤30）`
  if (!rest) return "缺少说明文字"
  return null
}

/** 对某个版本的正文逐条检查高亮小结；返回违规条数并登记到 failed/warned */
function checkBodyHighlight(body, label, ver, strict) {
  let badCount = 0
  for (const lm of body.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
    const why = checkHighlight(lm[1])
    if (why) {
      badCount++
      if (strict) {
        failed++
        if (failed <= 40) {
          console.error(`✗ [${label}] v${ver}：${why} —— ${lm[1].replace(/<[^>]+>/g, "").trim().slice(0, 40)}…`)
        }
      } else {
        warned++
      }
    }
  }
  return badCount
}

// ---------- A. 游戏内履历 ----------
const sandbox = { window: {} }
vm.createContext(sandbox)
try {
  vm.runInContext(fs.readFileSync(CHANGELOG, "utf8"), sandbox)
} catch (e) {
  console.error("✗ changelog-data.js 无法执行：" + e.message)
  process.exit(1)
}
const html = sandbox.window.__CHANGELOG_HTML
if (typeof html !== "string") {
  console.error("✗ 找不到 window.__CHANGELOG_HTML 字符串")
  process.exit(1)
}
const groups = [...html.matchAll(/<div class="setting-group">[\s\S]*?<\/div>/g)].map((m) => m[0])
const MENU_HTML = fs.readFileSync(path.join(DIST, "menu.html"), "utf8")
const menuVer = (MENU_HTML.match(
  /__BILLIARDS_VERSION__\s*=\s*"([0-9.]+)/
) || [])[1]
if (groups.length !== 1) {
  console.error(`✗ [游戏内] 仅应保留当前版本 1 组，实际 ${groups.length} 组`)
  failed++
}
const ingameVer = (groups[0] && groups[0].match(/<h3>\s*v?([0-9][^<\s·]*)/) || [])[1] || ""
if (menuVer && ingameVer !== menuVer) {
  console.error(`✗ [游戏内] 版本不一致：changelog-data.js=v${ingameVer}，menu.html=v${menuVer}`)
  failed++
}
for (const g of groups) {
  const hm = g.match(/<h3>\s*v?([0-9][^<\s·]*)/)
  const ver = hm ? hm[1] : ""
  const body = g.replace(/<h3>[\s\S]*?<\/h3>/, "")
  const hasLi = /<li[^>]*>[\s\S]*?<\/li>/i.test(body)
  const nakedP = /<p\b[^>]*>/i.test(body)          // 任何 <p>（裸段落或嵌套）
  const emptyUl = /<ul[^>]*>\s*<\/ul>/i.test(body)
  checked++

  if (!ver) { console.error(`✗ [游戏内] 无法解析版本号的条目：${g.slice(0, 60)}…`); failed++; continue }
  const strict = cmpVer(ver, SINCE) >= 0
  const bad = nakedP || emptyUl || !hasLi
  if (bad) {
    if (strict) {
      const why = nakedP ? "裸/嵌套 <p>" : emptyUl ? "空 <ul>" : "无 <li>"
      console.error(`✗ [游戏内] v${ver}：${why} —— ${body.replace(/<[^>]+>/g, "").trim().slice(0, 50)}…`)
      failed++
    } else {
      warned++
    }
  } else {
    checkBodyHighlight(body, "游戏内", ver, strict)
  }
}

// ---------- B. 发布页卡片 ----------
const page = fs.readFileSync(INDEX, "utf8")
const cards = [...page.matchAll(/<div class="card">\s*\n\s*<h2>v([0-9][^<\s·]*)[^<]*<\/h2>([\s\S]*?)<\/div>/g)]
for (const m of cards) {
  const ver = m[1]
  const body = m[2]
  const hasLi = /<li[^>]*>[\s\S]*?<\/li>/i.test(body)
  const nakedP = /<p\b[^>]*>/i.test(body)
  const emptyUl = /<ul[^>]*>\s*<\/ul>/i.test(body)
  const strict = cmpVer(ver, SINCE) >= 0
  const bad = nakedP || emptyUl || !hasLi
  if (bad) {
    if (strict) {
      const why = nakedP ? "裸/嵌套 <p>" : emptyUl ? "空 <ul>" : "无 <li>"
      console.error(`✗ [发布页] v${ver}：${why}`)
      failed++
    } else {
      warned++
    }
  } else {
    checkBodyHighlight(body, "发布页", ver, strict)
  }
}

// ---------- C. 在线完整履历页（轻量骨架 + 全量数据文件） ----------
let archiveCount = 0
if (!fs.existsSync(ARCHIVE_PAGE) || !fs.existsSync(FULL_DATA)) {
  console.error("✗ 缺少在线完整履历骨架 changelog.html 或数据文件 changelog-full.js")
  failed++
} else {
  const archivePage = fs.readFileSync(ARCHIVE_PAGE, "utf8")
  if (!archivePage.includes("changelog-full.js") || !archivePage.includes("changelog-app.js")) {
    console.error("✗ [在线页] 骨架缺少 changelog-full.js / changelog-app.js 引用")
    failed++
  }
  if (archivePage.includes('<div class="setting-group">')) {
    console.error("✗ [在线页] 全量正文不应内联在骨架中（应放 changelog-full.js）")
    failed++
  }
  const fullBox = { window: {} }
  vm.createContext(fullBox)
  try {
    vm.runInContext(fs.readFileSync(FULL_DATA, "utf8"), fullBox)
  } catch (e) {
    console.error("✗ changelog-full.js 无法执行：" + e.message)
    failed++
  }
  const archiveHtml = fullBox.window.__FULL_CHANGELOG_HTML || ""
  const archiveGroups = [...archiveHtml.matchAll(/<div class="setting-group">[\s\S]*?<\/div>/g)].map((m) => m[0])
  archiveCount = archiveGroups.length
  const versions = archiveGroups.map((g) => (g.match(/<h3>\s*v?([0-9][^<\s·]*)/) || [])[1] || "")
  if (archiveCount < 448) {
    console.error(`✗ [在线页] 完整履历被裁剪：仅 ${archiveCount} 组（应 ≥448）`)
    failed++
  }
  if (!versions.includes("1.0.4")) {
    console.error("✗ [在线页] 缺少初版 v1.0.4")
    failed++
  }
  if (menuVer && versions[0] !== menuVer) {
    console.error(`✗ [在线页] 首条不是当前版本：v${versions[0]}（应 v${menuVer}）`)
    failed++
  }
  for (const g of archiveGroups) {
    const hm = g.match(/<h3>\s*v?([0-9][^<\s·]*)/)
    const ver = hm ? hm[1] : ""
    const body = g.replace(/<h3>[\s\S]*?<\/h3>/, "")
    const hasLi = /<li[^>]*>[\s\S]*?<\/li>/i.test(body)
    const nakedP = /<p\b[^>]*>/i.test(body)
    const emptyUl = /<ul[^>]*>\s*<\/ul>/i.test(body)
    const strict = cmpVer(ver, SINCE) >= 0
    if (nakedP || emptyUl || !hasLi) {
      if (strict) {
        const why = nakedP ? "裸/嵌套 <p>" : emptyUl ? "空 <ul>" : "无 <li>"
        console.error(`✗ [在线页] v${ver}：${why}`)
        failed++
      } else {
        warned++
      }
    } else {
      checkBodyHighlight(body, "在线页", ver, strict)
    }
  }
}

// ---------- D. 游戏内履历内联（menu.html，v2.6.1 起） ----------
// 背景：changelog-data.js 已不进 OTA/APK，游戏内若继续懒加载会读到旧安装包里的陈旧副本。
// 门禁保证 menu.html 内联数据存在且与 changelog-data.js 完全一致，杜绝「当前版本显示旧履历」。
const inlineMatch = MENU_HTML.match(/<script id="ingameChangelog">([\s\S]*?)<\/script>/)
if (!inlineMatch) {
  console.error('✗ [游戏内] menu.html 缺少内联履历 <script id="ingameChangelog">（会回退到旧 changelog-data.js）')
  failed++
} else {
  const inlineBox = { window: {} }
  vm.createContext(inlineBox)
  try {
    vm.runInContext(inlineMatch[1], inlineBox)
  } catch (e) {
    console.error("✗ [游戏内] menu.html 内联履历脚本无法执行：" + e.message)
    failed++
  }
  const inlineHtml = inlineBox.window.__CHANGELOG_HTML
  if (typeof inlineHtml !== "string" || !inlineHtml) {
    console.error("✗ [游戏内] menu.html 内联脚本未定义 window.__CHANGELOG_HTML")
    failed++
  } else if (inlineHtml !== html) {
    console.error("✗ [游戏内] menu.html 内联履历与 changelog-data.js 不一致（内联可能是旧版本）")
    failed++
  } else {
    console.log("✓ menu.html 内联履历与 changelog-data.js 完全一致")
  }
}

console.log(`校验完成：${checked} 组游戏内当前版本 + ${archiveCount} 组在线完整履历数据 + ${cards.length} 张发布页卡片；严格线 v${SINCE} 起。`)
if (warned) console.log(`  · ${warned} 条历史遗留（v${SINCE} 之前）已豁免`)
if (failed) {
  console.error(`\n✗ 变更履历格式校验失败：${failed} 处不合规。禁止发布。`)
  process.exit(1)
}
console.log("✓ 变更履历格式全部合规（近期版本均为 <ul><li> 列表 + <b>高亮小结</b>： 说明）")
