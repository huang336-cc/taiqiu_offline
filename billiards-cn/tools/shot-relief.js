const puppeteer = require("puppeteer-core")

const THEMES = [
  ["bingjingxuepo", "冰晶棱面"],
  ["azure", "青龙鳞"],
  ["xukonglilie", "虚空裂隙"],
  ["jinhuofengfeng", "烬火火焰"],
  ["youciyeying", "幽刺尖刺"],
]

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome", headless: false,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--disable-dev-shm-usage"],
  })
  const page = await browser.newPage()
  await page.setViewport({ width: 1200, height: 520, deviceScaleFactor: 1 })
  const errs = []
  page.on("pageerror", e => errs.push(e.message))
  await page.goto("http://127.0.0.1:8899/__cue_test.html", { waitUntil: "networkidle2" })
  await page.waitForFunction(() => window.__ready || window.__err, { timeout: 20000 })
  const err = await page.evaluate(() => window.__err)
  if (err) { console.log("INIT ERR:", err); await browser.close(); process.exit(1) }

  for (const [id, name] of THEMES) {
    await page.evaluate((tid) => {
      window.__p.setCueTheme(tid, "classic", "classic")
      window.__p.orbit = { yaw: 34, pitch: 26, zoom: 0.42 }
      window.__p.renderOnce()
    }, id)
    await new Promise(r => setTimeout(r, 400))
    const out = `/workspace/v1.22.8-凹凸-${name}.png`
    await page.screenshot({ path: out })
    console.log("SHOT:", out)
  }
  console.log("PAGE ERRORS:", errs.length ? errs.slice(0, 5) : "none")
  await browser.close()
})().catch(e => { console.error(e); process.exit(1) })
