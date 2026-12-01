/**
 * 硬断言：我的实现 vs 原型 的几何一致性（防止以后退化）
 * 对象可指定为本地 dist 或 APK 解包资源；基准始终是原型 index.html
 * 用法: node assert-vs-proto.js --dist=/path/to/dist
 */
const puppeteer = require("puppeteer-core")
const fs = require("fs")
const path = require("path")
const arg = process.argv.find(a => a.startsWith("--dist="))
const DIST = arg ? arg.split("=")[1] : "/workspace/dev/source/billiards-cn/dist"
const OUT = "/workspace/assert-vs-proto"
const sleep = ms => new Promise(r => setTimeout(r, ms))
const results = []
function chk(n, c, i) { results.push({ n, ok: !!c }); console.log((c ? "PASS" : "FAIL"), n, i || "") }

const SEL = {
  brand: ".brand", brandMark: ".brand-mark", brandText: ".brand-text",
  brandTextB: ".brand-text b", brandTextEm: ".brand-text em",
  topbar: ".topbar", hero: ".hero", heroHead: ".hero-head",
  eyebrow: ".hero-head .eyebrow", heroTitle: ".hero-title",
  heroTitleSpan: ".hero-title span", heroTitleEm: ".hero-title em",
  heroArt: ".hero-art", console: ".console", skinRow: ".skin-row", dock: ".dock"
}
;(async () => {
  fs.mkdirSync(OUT, { recursive: true })
  const br = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: true, protocolTimeout: 300000,
    args: ["--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--allow-file-access-from-files", "--user-data-dir=/tmp/chrome-avp-" + Date.now()]
  })
  const p = await br.newPage()
  const errs = []; p.on("pageerror", e => errs.push(String(e.message)))

  const measure = () => {
    const SEL = {
      brand: ".brand", brandMark: ".brand-mark", brandText: ".brand-text",
      brandTextB: ".brand-text b", brandTextEm: ".brand-text em",
      topbar: ".topbar", hero: ".hero", heroHead: ".hero-head",
      eyebrow: ".hero-head .eyebrow", heroTitle: ".hero-title",
      heroTitleSpan: ".hero-title span", heroTitleEm: ".hero-title em",
      heroArt: ".hero-art", console: ".console", skinRow: ".skin-row", dock: ".dock"
    }
    const out = {}
    for (const [k, sel] of Object.entries(SEL)) {
      const el = document.querySelector(sel)
      if (!el) { out[k] = null; continue }
      const r = el.getBoundingClientRect()
      out[k] = { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }
    }
    out.skinCards = [...document.querySelectorAll(".skin-row .skin-card")].map(e => {
      const r = e.getBoundingClientRect()
      return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }
    })
    out.thumbs = [...document.querySelectorAll(".skin-row .skin-thumb")].map(e => {
      const r = e.getBoundingClientRect()
      return { x: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height) }
    })
    out.brandText = (document.querySelector(".brand-text") || {}).textContent.replace(/\s+/g, " ").trim()
    out.heroTitleTxt = (document.querySelector(".hero-title span") || {}).textContent || ""
    out.eyebrowTxt = (document.querySelector(".hero-head .eyebrow") || {}).textContent || ""
    return out
  }

  const load = async (url, theme) => {
    await p.goto(url, { waitUntil: "load", timeout: 60000 })
    await p.evaluate(t => {
      const r = document.documentElement
      r.setAttribute("data-theme", t); r.setAttribute("data-ui-theme", t); r.setAttribute("data-home-theme", t)
      try {
        const raw = localStorage.getItem("billiards_cn_settings_v1")
        const s = raw ? JSON.parse(raw) : {}
        s.uiTheme = t; s.scene = "room"
        localStorage.setItem("billiards_cn_settings_v1", JSON.stringify(s))
      } catch (e) {}
    }, theme)
    await p.reload({ waitUntil: "load" })
    await sleep(900)
    return p.evaluate(measure)
  }

  const VPS = [
    { w: 1200, h: 540, l: "横屏540", landscape: true },
    { w: 960, h: 420, l: "横屏420", landscape: true },
    { w: 400, h: 850, l: "竖屏", landscape: false },
    { w: 1280, h: 800, l: "桌面", landscape: false }
  ]

  for (const vp of VPS) {
    await p.setViewport({ width: vp.w, height: vp.h, isLandscape: vp.landscape, deviceScaleFactor: 2 })
    const proto = await load("http://127.0.0.1:8199/index.html", "ivory")
    const mine = await load("file://" + path.join(DIST, "menu.html"), "ivory")
    console.log(`\n===== ${vp.l} (${vp.w}x${vp.h}) =====`)
    for (const k of Object.keys(SEL)) {
      const a = proto[k], b = mine[k]
      if (!a || !b) { chk(`[${vp.l}] ${k} 存在`, !!(a && b), `proto=${!!a} mine=${!!b}`); continue }
      const d = []
      for (const f of ["x", "y", "w", "h"]) if (a[f] !== b[f]) d.push(`${f}:${a[f]}→${b[f]}`)
      chk(`[${vp.l}] ${k} 几何一致`, d.length === 0, d.join(" "))
    }
    chk(`[${vp.l}] 品牌文案=奥特曼的台球`, mine.brandText.includes("奥特曼的台球") && mine.brandText.includes("ATMAN"), mine.brandText)
    chk(`[${vp.l}] 球台外观卡片数=2`, mine.skinCards.length === 2, String(mine.skinCards.length))
    if (proto.skinCards.length === 2 && mine.skinCards.length === 2) {
      for (let i = 0; i < 2; i++) {
        const d = []
        for (const f of ["x", "y", "w", "h"]) if (proto.skinCards[i][f] !== mine.skinCards[i][f]) d.push(`${f}:${proto.skinCards[i][f]}→${mine.skinCards[i][f]}`)
        chk(`[${vp.l}] 球台外观卡${i + 1}尺寸一致`, d.length === 0, d.join(" "))
      }
    }
    await p.screenshot({ path: `${OUT}/${vp.l}.png` })
  }
  chk("无JS报错", errs.length === 0, JSON.stringify(errs))
  await br.close()
  const pass = results.filter(r => r.ok).length
  console.log(`\n结果: ${pass}/${results.length} 通过`)
  fs.writeFileSync(`${OUT}/report.json`, JSON.stringify({ dist: DIST, pass, total: results.length, results, errs }, null, 2))
})().catch(e => { console.error("FATAL", e); process.exit(1) })
