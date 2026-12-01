/**
 * 截图：设置页「游戏更新」区块（支持线上地址）
 *   BASE=https://... node tools/render/shot-ota.js
 */
const puppeteer = require("puppeteer-core")

const BASE = process.env.BASE || "http://127.0.0.1:8081"
const SC = process.env.SC || ""

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/chromium",
    headless: false,
    args: [
      "--no-sandbox",
      "--hide-scrollbars",
      "--disable-dev-shm-usage",
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--window-size=1280,900",
      "--user-data-dir=/tmp/chrome-shotota-" + Date.now(),
    ],
  })
  const page = await browser.newPage()
  await page.setViewport({ width: 1280, height: 900 })
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))

  const url = BASE + "/menu.html" + (SC ? "?sharecode=" + SC : "")
  const t0 = Date.now()
  await page.goto(url, { waitUntil: "networkidle2", timeout: 60000 })
  console.log("加载耗时", Date.now() - t0, "ms")
  await new Promise((r) => setTimeout(r, 800))

  await page.evaluate(() => {
    document.querySelectorAll(".screen").forEach((s) => s.classList.remove("active"))
    document.getElementById("screen-settings").classList.add("active")
  })
  await new Promise((r) => setTimeout(r, 300))

  // 滚到「游戏更新」区块
  await page.evaluate(() => {
    const g = document.getElementById("otaGroup")
    if (g) g.scrollIntoView({ block: "center" })
  })
  await new Promise((r) => setTimeout(r, 500))

  await page.screenshot({ path: process.env.OUT || "/workspace/v1.15.0-设置页更新入口.png" })

  const info = await page.evaluate(() => {
    const g = document.getElementById("otaGroup")
    const r = g ? g.getBoundingClientRect() : null
    return {
      version: window.__BILLIARDS_VERSION__,
      visible: !!g,
      rect: r ? { top: Math.round(r.top), h: Math.round(r.height) } : null,
      text: g ? g.innerText.replace(/\n+/g, " | ").slice(0, 200) : "",
    }
  })
  console.log(JSON.stringify(info, null, 2))
  console.log("pageerror:", errors.length ? errors.join("; ") : "无")

  await browser.close()
})().catch((e) => {
  console.error("FAILED", e.message)
  process.exit(1)
})
