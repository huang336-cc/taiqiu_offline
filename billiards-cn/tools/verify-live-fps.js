const puppeteer = require("puppeteer-core")
const BASE = "https://a7b9dc0cd0da80587.app.workbuddy.host"
;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome", headless: false,
    args: ["--no-sandbox","--hide-scrollbars","--no-zygote","--use-gl=angle","--use-angle=swiftshader",
      "--enable-unsafe-swiftshader","--user-data-dir=/tmp/chrome-live-fps","--in-process-gpu",
      "--disable-gpu-sandbox","--window-size=900,1300"],
  })
  const page = await browser.newPage()
  await page.setViewport({ width: 900, height: 1300 })
  const errs = []
  page.on("pageerror", e => errs.push(String(e).split("\n")[0]))
  page.on("console", m => { if (m.type() === "error") errs.push(m.text().slice(0, 140)) })
  await page.goto(BASE + "/menu.html?sharecode=I67DJCFW6E", { waitUntil: "networkidle2" })
  await page.evaluate(() => localStorage.setItem("billiards_cn_settings_v1", JSON.stringify({ fpsCap: 60, language: "zh" })))
  await page.reload({ waitUntil: "networkidle2" })
  await page.waitForSelector("#btnSettings", { visible: true })
  await new Promise(r => setTimeout(r, 1500))
  const ver = await page.evaluate(() => window.__BILLIARDS_VERSION__)
  await page.click("#btnSettings")
  await new Promise(r => setTimeout(r, 800))
  const before = await page.evaluate(() => {
    const el = document.querySelector("#setFpsCap")
    if (!el) return { exists: false }
    el.closest(".setting-group").scrollIntoView({ block: "center" })
    return { exists: true, value: el.value, text: document.querySelector("#setFpsCapVal").textContent,
      title: el.closest(".setting-group").querySelector("h3").textContent }
  })
  await new Promise(r => setTimeout(r, 300))
  await page.screenshot({ path: "/tmp/live-fps-setting.png" })
  const after = await page.evaluate(() => {
    const el = document.querySelector("#setFpsCap")
    el.value = "4"
    el.dispatchEvent(new Event("input", { bubbles: true }))
    return { text: document.querySelector("#setFpsCapVal").textContent,
      stored: JSON.parse(localStorage.getItem("billiards_cn_settings_v1")).fpsCap }
  })
  console.log("版本:", ver)
  console.log("初始:", JSON.stringify(before))
  console.log("拖到不限制:", JSON.stringify(after))
  console.log("页面错误:", errs.filter(e => !/WebGL|GPU/i.test(e)).slice(0, 5), "错误总数:", errs.length)
  await browser.close()
})()
