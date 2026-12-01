/** 诊断：二级屏打开时，首页主题圆点是否可点、点击是否生效 */
const puppeteer = require("puppeteer-core")
const BASE = "http://127.0.0.1:8190"
const sleep = ms => new Promise(r => setTimeout(r, ms))
;(async () => {
  const br = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: false, protocolTimeout: 300000,
    args: ["--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--window-size=1070,506", "--user-data-dir=/tmp/chrome-dot-" + Date.now()]
  })
  const p = await br.newPage()
  await p.setViewport({ width: 1070, height: 506, isLandscape: true })
  await p.goto(BASE + "/menu.html", { waitUntil: "load", timeout: 90000 })
  await p.evaluate(() => localStorage.removeItem("billiards_cn_settings_v1"))
  await p.reload({ waitUntil: "load" }); await sleep(800)

  for (const screen of ["settings", "cuetheme", "scene", "guide", "rules"]) {
    await p.evaluate(s => window.__menuShowScreen(s), screen); await sleep(350)
    const before = await p.evaluate(() => document.documentElement.getAttribute("data-ui-theme"))
    const probe = await p.evaluate(() => {
      const dot = document.querySelector('.theme-dot[data-theme-value="midnight"]')
      const r = dot.getBoundingClientRect()
      const cx = r.left + r.width/2, cy = r.top + r.height/2
      const top = document.elementFromPoint(cx, cy)
      return {
        homeActive: document.getElementById("screen-home").classList.contains("active"),
        homeDisplay: getComputedStyle(document.getElementById("screen-home")).display,
        dotRect: {x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height)},
        topEl: top ? (String(top.className)||top.tagName) : null,
        topIsDot: !!(top && top.classList && top.classList.contains("theme-dot"))
      }
    })
    await p.click('.theme-dot[data-theme-value="midnight"]').catch(e=>{})
    await sleep(300)
    const after = await p.evaluate(() => document.documentElement.getAttribute("data-ui-theme"))
    console.log(screen, "before=", before, "after=", after, "changed=", before!==after, JSON.stringify(probe))
    // 复位主题
    await p.evaluate(() => { document.documentElement.setAttribute("data-ui-theme","ivory"); document.documentElement.setAttribute("data-home-theme","ivory") })
  }
  await br.close()
})().catch(e => { console.error("FATAL", e); process.exit(1) })
