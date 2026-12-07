const puppeteer = require("puppeteer-core")
const fs = require("fs")
;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome", headless: false,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--disable-dev-shm-usage"],
  })
  const page = await browser.newPage()
  await page.setViewport({ width: 1220, height: 700, deviceScaleFactor: 1 })
  const errs = []
  page.on("pageerror", e => errs.push(e.message))
  page.on("console", m => { if (m.type() === "error" && !/favicon/.test(m.text())) errs.push(m.text()) })
  await page.goto("http://127.0.0.1:8899/__glb_compare.html", { waitUntil: "networkidle2" })
  await page.waitForFunction(() => window.__ready || window.__err, { timeout: 30000 })
  const err = await page.evaluate(() => window.__err)
  if (err) { console.log("ERR:", err); await browser.close(); process.exit(1) }
  await new Promise(r => setTimeout(r, 300))
  const url = await page.evaluate(() => {
    const cv = document.getElementById("c")
    return cv.toDataURL("image/png")
  })
  const b64 = (url || "").split(",")[1]
  fs.writeFileSync("/workspace/v1.22.7-GLB三态对比.png", Buffer.from(b64, "base64"))
  console.log("SHOT: /workspace/v1.22.7-GLB三态对比.png")
  console.log("ERRORS:", errs.length ? errs.slice(0, 4) : "none")
  await browser.close()
})().catch(e => { console.error(e); process.exit(1) })
