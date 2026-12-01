/**
 * v1.15.0 冒烟：菜单/设置/对局页无 JS 报错，且新增的「游戏更新」区块在浏览器
 * 环境下正确降级（不显示检查按钮、不发请求）。
 */
const puppeteer = require("puppeteer-core")

const BASE = process.env.BASE || "http://127.0.0.1:8081"

;(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/chromium",
    headless: false,
    args: [
      "--no-sandbox",
      "--hide-scrollbars",
      "--disable-dev-shm-usage",
      "--no-zygote",
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--window-size=1280,800",
      "--user-data-dir=/tmp/chrome-smoke1150-"+Date.now(),
    ],
  })
  const page = await browser.newPage()
  page.on("console", (m) => { if (m.type() === "log" && m.text().includes("WebGL")) console.log("  [webgl]", m.text().slice(0,90)) })
  await page.setViewport({ width: 1280, height: 800 })

  const errors = []
  const requests = []
  page.on("console", (m) => {
    if (m.type() === "error") errors.push("console: " + m.text())
  })
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message))
  page.on("request", (r) => requests.push(r.url()))

  await page.goto(BASE + "/menu.html", { waitUntil: "networkidle2", timeout: 60000 })
  await new Promise((r) => setTimeout(r, 1200))

  const ver = await page.evaluate(() => window.__BILLIARDS_VERSION__)
  console.log("页面版本:", ver)

  // 切到设置屏
  await page.evaluate(() => {
    document.querySelectorAll(".screen").forEach((s) => s.classList.remove("active"))
    document.getElementById("screen-settings").classList.add("active")
    window.scrollTo(0, 0)
  })
  await new Promise((r) => setTimeout(r, 400))

  const ota = await page.evaluate(() => {
    const g = document.getElementById("otaGroup")
    if (!g) return { exists: false }
    const btn = document.getElementById("btnCheckUpdate")
    const hint = document.getElementById("otaHintOnly")
    const ver = document.getElementById("otaVersion")
    const auto = document.getElementById("setAutoUpdate")
    return {
      exists: true,
      checkBtnShown: btn ? getComputedStyle(btn).display !== "none" : false,
      checkBtnDisabled: btn ? btn.disabled : null,
      hintShown: hint ? getComputedStyle(hint).display !== "none" : false,
      versionText: ver ? ver.textContent : "",
      autoChecked: auto ? auto.checked : null,
      autoDisabled: auto ? auto.disabled : null,
    }
  })
  console.log("OTA 区块:", JSON.stringify(ota))

  await page.screenshot({ path: "/workspace/v1.15.0-设置页更新入口.png" })

  // 对局页
  await page.goto(BASE + "/play.html", { waitUntil: "networkidle2", timeout: 60000 })
  await new Promise((r) => setTimeout(r, 3500))
  const canvas = await page.evaluate(() => {
    const c = document.querySelector("canvas")
    return c ? { w: c.width, h: c.height } : null
  })
  console.log("play canvas:", JSON.stringify(canvas))
  await page.screenshot({ path: "/workspace/v1.15.0-开局页.png" })
  await page.evaluate(() => {
    const b = [...document.querySelectorAll("button, .btn")].find((x) => (x.textContent || "").includes("开始游戏"))
    if (b) b.click()
  })
  await new Promise((r) => setTimeout(r, 5000))
  await page.screenshot({ path: "/workspace/v1.15.0-对局页.png" })
  const gl = await page.evaluate(() => {
    const c = document.querySelector("canvas")
    if (!c) return "no canvas"
    const g = c.getContext("webgl2") || c.getContext("webgl")
    return g ? g.getParameter(g.VERSION) : "no gl"
  })
  console.log("对局 WebGL:", gl)

  console.log("请求数:", requests.length)
  console.log("JS 错误:", errors.length ? errors.join("\n") : "无")

  await browser.close()
  if (errors.length) process.exit(1)
})().catch((e) => {
  console.error("FAILED", e)
  process.exit(1)
})
