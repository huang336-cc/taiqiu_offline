const puppeteer = require("puppeteer-core")
;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome", headless: false,
    args: ["--no-sandbox","--disable-setuid-sandbox","--no-zygote","--disable-dev-shm-usage"],
  })
  const page = await browser.newPage()
  await page.setViewport({ width: 620, height: 1200, deviceScaleFactor: 1 })
  const errs = []
  page.on("pageerror", e => errs.push(e.message))
  await page.goto("http://127.0.0.1:8899/__tex_test.html", { waitUntil: "networkidle2" })
  await page.waitForFunction(() => window.__ready || window.__err, { timeout: 20000 })
  const err = await page.evaluate(() => window.__err)
  if (err) { console.log("ERR:", err); await browser.close(); process.exit(1) }
  await page.screenshot({ path: "/workspace/v1.22.6-青竹贴图.png", fullPage: true })
  console.log("SHOT: /workspace/v1.22.6-青竹贴图.png")
  console.log("ERRORS:", errs.length ? errs : "none")
  await browser.close()
})().catch(e => { console.error(e); process.exit(1) })
