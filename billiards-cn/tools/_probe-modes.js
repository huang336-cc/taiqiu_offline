const puppeteer = require("puppeteer-core")
;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: "new",
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--no-zygote", "--ozone-platform=headless",
      "--disable-gpu", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  })
  const page = await browser.newPage()
  await page.setViewport({ width: 1000, height: 700 })
  // 1) 首页设置分段
  await page.goto("http://127.0.0.1:8904/menu.html", { waitUntil: "networkidle2" })
  await new Promise(r => setTimeout(r, 1500))
  const menuRes = await page.evaluate(() => {
    const btns = document.querySelectorAll("[data-aim-mode-value]")
    if (!btns.length) return { err: "no seg buttons" }
    const walk = document.querySelector('[data-aim-mode-value="walk"]')
    walk.click()
    const raw = JSON.parse(localStorage.getItem("billiards_cn_settings_v1") || "{}")
    const active = document.querySelector("#aimLineModeSeg .seg-btn.active")
    return { count: btns.length, stored: raw.aimLineMode, active: active && active.textContent.trim() }
  })
  console.log("menu:", JSON.stringify(menuRes))
  // 2) 局内设置下拉
  await page.goto("http://127.0.0.1:8904/help.html", { waitUntil: "networkidle2" })
  await new Promise(r => setTimeout(r, 800))
  const helpRes = await page.evaluate(() => {
    const sel = document.getElementById("tline")
    if (!sel) return { err: "no select" }
    sel.value = "full"
    sel.dispatchEvent(new Event("change", { bubbles: true }))
    const raw = JSON.parse(localStorage.getItem("billiards_cn_settings_v1") || "{}")
    return { options: sel.options.length, stored: raw.aimLineMode }
  })
  console.log("help:", JSON.stringify(helpRes))
  await browser.close()
})()
