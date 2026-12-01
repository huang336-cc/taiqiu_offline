/**
 * 诊断：设置/球杆主题二级屏全乱 + 满屏雪花 + 主题圆点点击无效
 * 按用户截图横屏视口复现。
 */
const puppeteer = require("puppeteer-core")
const fs = require("fs")
const BASE = "http://127.0.0.1:8190"
const OUT = "/workspace/diag-menu-broken"
const sleep = ms => new Promise(r => setTimeout(r, ms))
;(async () => {
  fs.mkdirSync(OUT, { recursive: true })
  const br = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: false, protocolTimeout: 300000,
    args: ["--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--window-size=1070,506", "--user-data-dir=/tmp/chrome-diag-" + Date.now()]
  })
  const p = await br.newPage()
  await p.setViewport({ width: 1070, height: 506, isLandscape: true })
  const errs = []; p.on("pageerror", e => errs.push(String(e.message)))
  await p.goto(BASE + "/menu.html", { waitUntil: "load", timeout: 90000 })
  await p.evaluate(() => localStorage.removeItem("billiards_cn_settings_v1"))
  await p.reload({ waitUntil: "load" }); await sleep(900)

  const snap = async label => {
    await p.screenshot({ path: `${OUT}/${label}.png` })
    const state = await p.evaluate(() => {
      const home = document.getElementById("screen-home")
      const hs = getComputedStyle(home)
      const grain = home.querySelector(".grain")
      const gs = grain ? getComputedStyle(grain) : null
      const active = [...document.querySelectorAll(".screen.active")].map(s => s.id)
      const dotOn = [...document.querySelectorAll(".theme-dot")].map(d => ({
        v: d.dataset.themeValue, on: d.classList.contains("on"), active: d.classList.contains("active")
      }))
      return {
        theme: document.documentElement.getAttribute("data-ui-theme"),
        homeDisplay: hs.display, homeActive: home.classList.contains("active"),
        grainDisplay: gs ? gs.display : null, grainPos: gs ? gs.position : null,
        grainOpacity: gs ? gs.opacity : null,
        activeScreens: active, dotOn
      }
    })
    console.log(label, JSON.stringify(state))
    return state
  }

  console.log("=== 1) 首页初始 ===")
  await snap("01-home")

  console.log("=== 2) 点击设置按钮 ===")
  await p.click("#btnSettings"); await sleep(500)
  await snap("02-settings")

  console.log("=== 3) 从设置返回首页，点外观里的球杆主题 ===")
  await p.evaluate(() => window.__menuShowScreen("home")); await sleep(300)
  // 点球杆主题 menu-row
  await p.click('.skin-card[data-target="cuetheme"]'); await sleep(500)
  await snap("03-cuetheme")

  console.log("=== 4) 主题圆点点击测试 ===")
  await p.evaluate(() => window.__menuShowScreen("home")); await sleep(300)
  const before = await p.evaluate(() => document.documentElement.getAttribute("data-ui-theme"))
  // 用真实坐标点击 midnight 圆点
  const dot = await p.$('.theme-dot[data-theme-value="midnight"]')
  const box = await dot.boundingBox()
  console.log("midnight dot box", JSON.stringify(box))
  await p.evaluate((x, y, w, h) => {
    window.__box = { x, y, w, h }
  }, box.x, box.y, box.width, box.height)
  const topAt = await p.evaluate(() => {
    const b = window.__box
    const el = document.elementFromPoint(b.x + b.w/2, b.y + b.h/2)
    return el ? { cls: String(el.className), tag: el.tagName, theme: el.getAttribute && el.getAttribute("data-theme-value") } : null
  })
  console.log("圆点中心最上层元素", JSON.stringify(topAt))
  await p.click('.theme-dot[data-theme-value="midnight"]'); await sleep(500)
  const after = await p.evaluate(() => ({
    theme: document.documentElement.getAttribute("data-ui-theme"),
    stored: JSON.parse(localStorage.getItem("billiards_cn_settings_v1") || "{}").uiTheme
  }))
  console.log("主题 before=", before, " after=", JSON.stringify(after))
  await snap("04-after-dot-click")

  console.log("=== JS 错误 ===", JSON.stringify(errs))
  await br.close()
})().catch(e => { console.error("FATAL", e); process.exit(1) })
