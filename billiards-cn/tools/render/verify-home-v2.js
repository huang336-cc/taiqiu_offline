/** 首页 v2 快速截图验收（真实 Chromium，横屏/竖屏/桌面 × 三主题） */
const puppeteer = require("puppeteer-core")
const fs = require("fs")
const BASE = (() => { const h = process.argv.find(a=>a.startsWith("--base=")); return h ? h.split("=")[1] : "http://127.0.0.1:8190" })()
const OUT = (() => { const h = process.argv.find(a=>a.startsWith("--out=")); return h ? h.split("=")[1] : "/workspace/home-v2-verify" })()
const sleep = ms => new Promise(r=>setTimeout(r,ms))

const VIEWPORTS = [
  { name: "phone",     width: 1200, height: 540 },  // 设计稿基准（2400×1080 @2x）
  { name: "landscape", width: 960, height: 540 },   // APP 主场景横屏
  { name: "portrait",  width: 540, height: 960 },   // 竖屏
  { name: "desktop",   width: 1280, height: 720 },  // 桌面/大屏
]
const THEMES = ["felt", "ivory", "midnight"]

;(async () => {
  fs.mkdirSync(OUT, { recursive: true })
  const br = await puppeteer.launch({ executablePath: "/usr/bin/chromium", headless: false, protocolTimeout: 300000,
    args: ["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--window-size=1300,800","--user-data-dir=/tmp/chrome-hv2-"+Date.now()] })
  const p = await br.newPage()
  const errors = []
  p.on("pageerror", e => errors.push(String(e.message)))
  const report = { themes: {}, errors }
  for (const vp of VIEWPORTS) {
    await p.setViewport({ width: vp.width, height: vp.height, deviceScaleFactor: 1 })
    for (const t of THEMES) {
      var url = `${BASE}/menu.html?theme=${t}`
      if (BASE.indexOf("127.0.0.1") < 0) url += "&sharecode=I67DJCFW6E"
      await p.goto(url, { waitUntil: "load", timeout: 90000 })
      await sleep(700)
      // ?theme= 不写存档，只影响本次，正好用于选稿
      const tag = `${t}-${vp.name}`
      await p.screenshot({ path: `${OUT}/${tag}.png` })
      const state = await p.evaluate(() => {
        const home = document.getElementById("screen-home")
        const hero = document.querySelector("#screen-home .hero")
        const lobby = document.getElementById("lobby")
        const dock = document.getElementById("dock")
        const art = document.getElementById("heroArt")
        const cs = home ? getComputedStyle(home) : null
        return {
          theme: document.documentElement.getAttribute("data-ui-theme"),
          active: home?.classList.contains("active"),
          homeDisplay: cs?.display, homeH: home?.getBoundingClientRect().height,
          heroW: hero?.getBoundingClientRect().width,
          lobbyCols: lobby ? getComputedStyle(lobby).gridTemplateColumns : null,
          dockVisible: dock ? getComputedStyle(dock).display !== "none" : false,
          artSvg: !!art?.querySelector("svg"),
          dotOn: Array.from(document.querySelectorAll(".theme-dot")).filter(d=>d.classList.contains("on")).map(d=>d.getAttribute("data-set-theme")),
          scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth,
          scrollH: document.documentElement.scrollHeight, clientH: document.documentElement.clientHeight,
        }
      })
      report.themes[tag] = state
      console.log(tag, JSON.stringify(state))
    }
  }
  fs.writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 2))
  console.log("ERRORS:", errors.length, errors.slice(0,5))
  await br.close()
})().catch(e=>{console.error(e);process.exit(1)})
