const puppeteer = require("puppeteer-core")

const THEMES = [
  ["fengyuliujin", "凤羽鎏金"],
  ["moyunlongque", "墨云龙阙"],
  ["qianliyanshan", "千里砚山"],
]

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: false,
    args: [
      "--no-sandbox", "--disable-setuid-sandbox", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--enable-webgl", "--ignore-gpu-blocklist",
      "--disable-dev-shm-usage",
    ],
  })
  const page = await browser.newPage()
  await page.setViewport({ width: 1200, height: 520, deviceScaleFactor: 1 })
  page.on("pageerror", e => console.log("PAGEERR:", e.message))
  page.on("console", m => { if (m.type() === "error") console.log("CONSOLE-ERR:", m.text()) })
  await page.goto("http://127.0.0.1:8899/__cue_test.html", { waitUntil: "networkidle2" })
  await page.waitForFunction(() => window.__ready || window.__err, { timeout: 20000 })
  const err = await page.evaluate(() => window.__err)
  if (err) { console.log("INIT ERR:", err); await browser.close(); process.exit(1) }

  for (const [id, name] of THEMES) {
    await page.evaluate((themeId) => {
      window.__p.setCueTheme(themeId, "classic", "classic")
      window.__p.renderOnce()
    }, id)
    await new Promise(r => setTimeout(r, 400))
    const out = `/workspace/v1.22.4-球杆试点-${name}.png`
    await page.screenshot({ path: out })
    console.log("SHOT:", out)
    // 近景特写：拉近 zoom + 转动角度，突出接口/握把/杆身贴图细节
    await page.evaluate(() => {
      window.__p.orbit = { yaw: 8, pitch: 6, zoom: 0.42 }
      window.__p.renderOnce()
    })
    await new Promise(r => setTimeout(r, 400))
    const close = `/workspace/v1.22.4-球杆试点-${name}-近景.png`
    await page.screenshot({ path: close })
    console.log("SHOT:", close)
    await page.evaluate(() => {
      window.__p.orbit = { yaw: 20, pitch: 10, zoom: 1 }
      window.__p.renderOnce()
    })
  }
  await browser.close()
})().catch(e => { console.error(e); process.exit(1) })
