/**
 * 原型 vs 我的实现 —— 逐元素几何对比 + 并排截图
 * 视口用用户图尺寸 1200x540 @DPR2（=2400x1080 物理像素）
 */
const puppeteer = require("puppeteer-core")
const fs = require("fs")
const OUT = "/workspace/cmp-proto-mine"
const sleep = ms => new Promise(r => setTimeout(r, ms))
;(async () => {
  fs.mkdirSync(OUT, { recursive: true })
  const br = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: true, protocolTimeout: 300000,
    args: ["--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--user-data-dir=/tmp/chrome-cmp-" + Date.now()]
  })

  const measure = () => {
    const box = sel => {
      const el = document.querySelector(sel)
      if (!el) return null
      const r = el.getBoundingClientRect()
      const cs = getComputedStyle(el)
      return {
        x: Math.round(r.left), y: Math.round(r.top),
        w: Math.round(r.width), h: Math.round(r.height),
        fs: cs.fontSize, ls: cs.letterSpacing, disp: cs.display
      }
    }
    const list = sel => [...document.querySelectorAll(sel)].map(e => {
      const r = e.getBoundingClientRect()
      return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }
    })
    return {
      brand: box(".brand"),
      brandMark: box(".brand-mark"),
      brandTextB: box(".brand-text b"),
      brandTextEm: box(".brand-text em"),
      brandText: box(".brand-text"),
      topbar: box(".topbar"),
      hero: box(".hero"),
      heroHead: box(".hero-head"),
      eyebrow: box(".hero-head .eyebrow"),
      heroTitle: box(".hero-title"),
      heroTitleSpan: box(".hero-title span"),
      heroTitleSpanFs: (() => {
        const el = document.querySelector(".hero-title span")
        return el ? getComputedStyle(el).fontSize : null
      })(),
      heroTitleEmFs: (() => {
        const el = document.querySelector(".hero-title em")
        return el ? getComputedStyle(el).fontSize : null
      })(),
      heroTitleEm: box(".hero-title em"),
      heroArt: box(".hero-art"),
      console: box(".console"),
      skinRow: box(".skin-row"),
      skinCards: list(".skin-card"),
      skinThumbs: list(".skin-thumb"),
      skinCopyEm: list(".skin-copy em"),
      modeCards: list(".mode-card"),
      dock: box(".dock"),
      brandTextContent: (document.querySelector(".brand-text") || {}).textContent || ""
    }
  }

  const shot = async (url, tag, viewport) => {
    const p = await br.newPage()
    await p.setViewport(viewport)
    await p.goto(url, { waitUntil: "load", timeout: 60000 })
    await sleep(900)
    const m = await p.evaluate(measure)
    await p.screenshot({ path: `${OUT}/${tag}.png` })
    await p.close()
    return m
  }

  const VP = { width: 1200, height: 540, isLandscape: true, deviceScaleFactor: 2 }
  const proto = await shot("http://127.0.0.1:8199/index.html", "proto-ivory", VP)
  const mine = await shot("http://127.0.0.1:8190/menu.html", "mine-ivory", VP)

  const keys = ["brand", "brandMark", "brandText", "brandTextB", "brandTextEm", "topbar",
    "hero", "heroHead", "eyebrow", "heroTitle", "heroTitleSpan", "heroTitleEm", "heroArt",
    "console", "skinRow", "dock"]
  console.log("=== 几何对比（原型 | 我的）===")
  for (const k of keys) {
    const a = proto[k], b = mine[k]
    if (!a && !b) { console.log(`${k}: 原型无 / 我无`); continue }
    if (!a) { console.log(`${k}: 原型无 / 我 ${JSON.stringify(b)}`); continue }
    if (!b) { console.log(`${k}: 原型 ${JSON.stringify(a)} / 我无`); continue }
    const diff = []
    for (const f of ["x", "y", "w", "h"]) if (a[f] !== b[f]) diff.push(`${f}:${a[f]}→${b[f]}`)
    if (a.fs !== b.fs) diff.push(`fontSize:${a.fs}→${b.fs}`)
    console.log(`${k}: ${diff.length ? diff.join("  ") : "一致"}`)
  }
  console.log("heroTitle span 真实字号:", proto.heroTitleSpanFs, "→", mine.heroTitleSpanFs)
  console.log("heroTitle em 真实字号:", proto.heroTitleEmFs, "→", mine.heroTitleEmFs)
  console.log("\n原型 skinCards:", JSON.stringify(proto.skinCards))
  console.log("我方 skinCards:", JSON.stringify(mine.skinCards))
  console.log("原型 skinThumbs:", JSON.stringify(proto.skinThumbs))
  console.log("我方 skinThumbs:", JSON.stringify(mine.skinThumbs))
  console.log("原型 skinCopyEm:", JSON.stringify(proto.skinCopyEm))
  console.log("我方 skinCopyEm:", JSON.stringify(mine.skinCopyEm))
  console.log("\n原型 brandText:", proto.brandTextContent)
  console.log("我方 brandText:", mine.brandTextContent)
  console.log("原型 modeCards:", JSON.stringify(proto.modeCards))
  console.log("我方 modeCards:", JSON.stringify(mine.modeCards))
  await br.close()
})().catch(e => { console.error("FATAL", e); process.exit(1) })
