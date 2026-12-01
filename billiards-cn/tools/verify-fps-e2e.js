const puppeteer = require("puppeteer-core")

async function measure(browser, fpsCap) {
  const page = await browser.newPage()
  await page.setViewport({ width: 900, height: 600, deviceScaleFactor: 1 })
  await page.goto("http://127.0.0.1:8899/menu.html", { waitUntil: "networkidle2" })
  await page.evaluate(cap => {
    const s = JSON.parse(localStorage.getItem("billiards_cn_settings_v1") || "{}")
    s.fpsCap = cap
    localStorage.setItem("billiards_cn_settings_v1", JSON.stringify(s))
  }, fpsCap)
  await page.goto("http://127.0.0.1:8899/play.html?practice=true", { waitUntil: "networkidle2" })
  await new Promise(r => setTimeout(r, 4000))
  const res = await page.evaluate(async () => {
    const c = window.container
    if (!c) return { err: "no container" }
    let n = 0
    const orig = c.shouldRenderNow.bind(c)
    c.shouldRenderNow = function (t) { const ok = orig(t); if (ok) n++; return ok }
    const t0 = performance.now()
    await new Promise(res => setTimeout(res, 3000))
    const dt = (performance.now() - t0) / 1000
    const cap = (JSON.parse(localStorage.getItem("billiards_cn_settings_v1")) || {}).fpsCap
    return { rendered: n, secs: +dt.toFixed(2), fps: +(n / dt).toFixed(1), cap }
  })
  console.log("cap=" + fpsCap, JSON.stringify(res))
  await page.close()
}

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: "new",
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--no-zygote", "--ozone-platform=headless", "--disable-gpu",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  })
  await measure(browser, 30)
  await measure(browser, 60)
  await measure(browser, 0)
  await browser.close()
})()
