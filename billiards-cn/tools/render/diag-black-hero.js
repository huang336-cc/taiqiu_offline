/**
 * 复现用户新问题：felt 主题下球桌预览黑屏 + 主题圆点切换无效
 * 用户截图 2400x1080（DPR2 → CSS 1200x540），分别测 DPR1/DPR2 两种。
 */
const puppeteer = require("puppeteer-core")
const fs = require("fs")
const BASE = "http://127.0.0.1:8190"
const OUT = "/workspace/diag-black-hero"
const sleep = ms => new Promise(r => setTimeout(r, ms))
;(async () => {
  fs.mkdirSync(OUT, { recursive: true })
  const br = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: true, protocolTimeout: 300000,
    args: ["--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--window-size=1280,800", "--user-data-dir=/tmp/chrome-bh-" + Date.now()]
  })
  const p = await br.newPage()
  const errs = []; p.on("pageerror", e => errs.push(String(e.message)))
  await p.setViewport({ width: 1200, height: 540, isLandscape: true, deviceScaleFactor: 2 })
  await p.goto(BASE + "/menu.html", { waitUntil: "load", timeout: 90000 })
  await p.evaluate(() => localStorage.removeItem("billiards_cn_settings_v1"))
  await p.reload({ waitUntil: "load" }); await sleep(1000)

  const probe = () => p.evaluate(() => {
    const art = document.getElementById("heroArt")
    const svg = art && art.querySelector("svg")
    const stage = art && art.querySelector(".art-stage")
    const g = svg && svg.querySelector("#pv-heroFelt")
    const out = {
      theme: document.documentElement.getAttribute("data-ui-theme"),
      hasSvg: !!svg,
      svgBox: svg ? { w: Math.round(svg.getBoundingClientRect().width), h: Math.round(svg.getBoundingClientRect().height) } : null,
      svgViewBox: svg ? svg.getAttribute("viewBox") : null,
      stageBox: stage ? { w: Math.round(stage.getBoundingClientRect().width), h: Math.round(stage.getBoundingClientRect().height) } : null,
      heroArtBox: art ? { w: Math.round(art.getBoundingClientRect().width), h: Math.round(art.getBoundingClientRect().height) } : null,
      gradExists: !!g,
      gradDef: g ? (g.outerHTML || "").slice(0, 200) : null,
      defsIds: svg ? [...svg.querySelectorAll("defs > *")].map(d => d.id || d.tagName) : [],
      refIds: svg ? [...new Set([...svg.querySelectorAll("[fill],[stroke]")].map(e =>
        (e.getAttribute("fill") || "") + "|" + (e.getAttribute("stroke") || "")))]
        .flatMap(s => s.split("|")).filter(s => s.startsWith("url(")).map(s => s.slice(5, -1)) : [],
      // 采样 SVG 内几个点的实际渲染色
      sampleColors: []
    }
    // 采样：球台中心、边框、球
    if (svg) {
      const bb = svg.getBoundingClientRect()
      const pts = { felt: [0.5, 0.5], rail: [0.5, 0.13], ball: [0.62, 0.55] }
      out.sampleColors = Object.entries(pts).map(([k, [fx, fy]]) => {
        const el = document.elementFromPoint(bb.left + bb.width * fx, bb.top + bb.height * fy)
        return { k, el: el ? (el.id || el.className || el.tagName) : null }
      })
    }
    return out
  })

  for (const t of ["felt", "ivory", "midnight"]) {
    await p.click(`.theme-dot[data-theme-value="${t}"]`); await sleep(500)
    const st = await probe()
    console.log("=== " + t + " ===")
    console.log(JSON.stringify(st, null, 1))
    await p.screenshot({ path: `${OUT}/hero-${t}.png` })
  }
  console.log("JS错误", JSON.stringify(errs))
  await br.close()
})().catch(e => { console.error("FATAL", e); process.exit(1) })
