const puppeteer = require("puppeteer-core")

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/chromium",
    headless: "new",
    args: [
      "--no-sandbox", "--disable-setuid-sandbox", "--no-zygote",
      "--ozone-platform=headless", "--disable-gpu",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--window-size=900,1400",
    ],
  })
  const page = await browser.newPage()
  await page.setViewport({ width: 900, height: 1400, deviceScaleFactor: 1 })
  const errs = []
  page.on("pageerror", e => errs.push(String(e)))
  page.on("console", m => { if (m.type() === "error") errs.push("console: " + m.text()) })

  await page.goto("http://127.0.0.1:8899/menu.html", { waitUntil: "networkidle2" })
  await page.waitForSelector("#btnSettings", { visible: true })
  await page.evaluate(() => {
    localStorage.setItem("billiards_cn_settings_v1", JSON.stringify({ fpsCap: 60, language: "zh" }))
  })
  await page.reload({ waitUntil: "networkidle2" })
  await page.waitForSelector("#btnSettings", { visible: true })
  await new Promise(r => setTimeout(r, 800))
  await page.click("#btnSettings")
  await new Promise(r => setTimeout(r, 600))

  const info = await page.evaluate(() => {
    const el = document.querySelector("#setFpsCap")
    const row = el ? el.closest(".setting-group") : null
    const r = row ? row.getBoundingClientRect() : null
    return {
      exists: !!el,
      value: el && el.value,
      label: el && document.querySelector("#setFpsCapVal") && document.querySelector("#setFpsCapVal").textContent,
      groupTitle: row && row.querySelector("h3") && row.querySelector("h3").textContent,
      inViewport: r ? (r.top < window.innerHeight && r.bottom > 0) : false,
      rect: r && { top: Math.round(r.top), h: Math.round(r.height) },
      screen: document.querySelector("#screen-settings") && document.querySelector("#screen-settings").className,
    }
  })
  console.log("初始化：", JSON.stringify(info))

  // 滚到性能分组并截图
  await page.evaluate(() => {
    const el = document.querySelector("#setFpsCap")
    el.closest(".setting-group").scrollIntoView({ block: "center" })
  })
  await new Promise(r => setTimeout(r, 300))
  await page.screenshot({ path: "/tmp/fps-setting-zh.png" })

  // 拖到 120，再拖到「不限制」
  async function setSlider(idx) {
    await page.evaluate(v => {
      const el = document.querySelector("#setFpsCap")
      el.value = String(v)
      el.dispatchEvent(new Event("input", { bubbles: true }))
    }, idx)
    await new Promise(r => setTimeout(r, 200))
    return page.evaluate(() => ({
      text: document.querySelector("#setFpsCapVal").textContent,
      stored: JSON.parse(localStorage.getItem("billiards_cn_settings_v1")).fpsCap,
    }))
  }
  console.log("拖到下标3：", JSON.stringify(await setSlider(3)))
  console.log("拖到下标4：", JSON.stringify(await setSlider(4)))
  await page.screenshot({ path: "/tmp/fps-setting-unlimited.png" })

  // 切换英文，检查动态文案
  await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem("billiards_cn_settings_v1") || "{}")
    raw.language = "en"
    localStorage.setItem("billiards_cn_settings_v1", JSON.stringify(raw))
  })
  await page.reload({ waitUntil: "networkidle2" })
  await page.waitForSelector("#btnSettings", { visible: true })
  await new Promise(r => setTimeout(r, 600))
  await page.click("#btnSettings")
  await new Promise(r => setTimeout(r, 600))
  const en = await page.evaluate(() => {
    const el = document.querySelector("#setFpsCap")
    const g = el.closest(".setting-group")
    g.scrollIntoView({ block: "center" })
    return {
      title: g.querySelector("h3").textContent,
      label: g.querySelector("label").textContent,
      val: document.querySelector("#setFpsCapVal").textContent,
      hint: g.querySelector(".setting-hint").textContent.slice(0, 40),
    }
  })
  console.log("英文：", JSON.stringify(en))
  await new Promise(r => setTimeout(r, 300))
  await page.screenshot({ path: "/tmp/fps-setting-en.png" })

  // 与局内设置同源：改后写回中文 60，检查 help 页回显
  await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem("billiards_cn_settings_v1") || "{}")
    raw.language = "zh"; raw.fpsCap = 90
    localStorage.setItem("billiards_cn_settings_v1", JSON.stringify(raw))
  })
  const help = await browser.newPage()
  await help.goto("http://127.0.0.1:8899/help.html", { waitUntil: "networkidle2" })
  await new Promise(r => setTimeout(r, 600))
  const hv = await help.evaluate(() => ({
    val: document.querySelector("#fpscap") && document.querySelector("#fpscap").value,
    txt: document.querySelector("#fpscapv") && document.querySelector("#fpscapv").textContent,
  }))
  console.log("局内设置回显：", JSON.stringify(hv))

  console.log("JS 错误：", errs.length ? errs.slice(0, 5) : "无")
  await browser.close()
})()
