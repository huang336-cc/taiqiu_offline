const puppeteer = require("puppeteer-core")

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/chromium",
    headless: "new",
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--no-zygote", "--ozone-platform=headless", "--disable-gpu",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  })
  for (const vp of [
    { name: "phone", width: 390, height: 844, dpr: 3, rot: 0 },
    { name: "phone-land", width: 844, height: 390, dpr: 3, rot: 0 },
    { name: "pad", width: 1280, height: 800, dpr: 2, rot: 0 },
  ]) {
    const page = await browser.newPage()
    await page.setViewport({ width: vp.width, height: vp.height, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
    await page.goto("http://127.0.0.1:8899/menu.html", { waitUntil: "networkidle2" })
    await page.evaluate(() => localStorage.setItem("billiards_cn_settings_v1", JSON.stringify({ fpsCap: 120, language: "zh" })))
    await page.reload({ waitUntil: "networkidle2" })
    await page.waitForSelector("#btnSettings", { visible: true })
    await new Promise(r => setTimeout(r, 700))
    await page.click("#btnSettings")
    await new Promise(r => setTimeout(r, 500))
    const m = await page.evaluate(() => {
      const g = document.querySelector("#setFpsCap").closest(".setting-group")
      g.scrollIntoView({ block: "center" })
      const row = g.querySelector(".setting-row")
      const lbl = row.querySelector("label").getBoundingClientRect()
      const inp = row.querySelector("input").getBoundingClientRect()
      const val = row.querySelector(".range-val").getBoundingClientRect()
      const scroll = document.querySelector("#screen-settings .scroll")
      return {
        label: [Math.round(lbl.left), Math.round(lbl.right), Math.round(lbl.width)],
        range: [Math.round(inp.left), Math.round(inp.right), Math.round(inp.width)],
        val: [Math.round(val.left), Math.round(val.right)],
        overflowX: scroll.scrollWidth > scroll.clientWidth + 1,
        valText: document.querySelector("#setFpsCapVal").textContent,
        fits: val.right <= window.innerWidth - 4,
      }
    })
    await new Promise(r => setTimeout(r, 250))
    await page.screenshot({ path: `/tmp/fps-${vp.name}.png` })
    console.log(vp.name, JSON.stringify(m))
    await page.close()
  }
  await browser.close()
})()
