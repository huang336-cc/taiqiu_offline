const puppeteer = require("puppeteer-core")

const VIEWS = [
  ["整体", { yaw: 20, pitch: 10, zoom: 1 }],
  ["近景", { yaw: 6, pitch: 4, zoom: 0.45 }],
  ["斜侧", { yaw: 40, pitch: 22, zoom: 0.62 }],
  ["杆尾", { yaw: 155, pitch: 8, zoom: 0.5 }],
]

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: false,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--disable-dev-shm-usage"],
  })
  const page = await browser.newPage()
  await page.setViewport({ width: 1200, height: 520, deviceScaleFactor: 1 })
  const errs = []
  page.on("pageerror", e => errs.push(e.message))
  page.on("console", m => { if (m.type() === "error" && !/favicon/.test(m.text())) errs.push(m.text()) })
  await page.goto("http://127.0.0.1:8899/__cue_test.html", { waitUntil: "networkidle2" })
  await page.waitForFunction(() => window.__ready || window.__err, { timeout: 20000 })
  const err = await page.evaluate(() => window.__err)
  if (err) { console.log("INIT ERR:", err); await browser.close(); process.exit(1) }

  for (const [name, orbit] of VIEWS) {
    await page.evaluate((o) => {
      window.__p.orbit = o
      window.__p.renderOnce()
    }, orbit)
    await new Promise(r => setTimeout(r, 400))
    const out = `/workspace/v1.22.6-青竹听风-${name}.png`
    await page.screenshot({ path: out })
    console.log("SHOT:", out)
  }
  console.log("PAGE ERRORS:", errs.length ? errs : "none")
  await browser.close()
})().catch(e => { console.error(e); process.exit(1) })
