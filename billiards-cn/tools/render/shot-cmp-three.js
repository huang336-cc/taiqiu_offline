/**
 * 生成「原型 vs 我的实现」三主题并排对比图
 * 用法: node shot-cmp-three.js [--vp=1200x540]
 */
const puppeteer = require("puppeteer-core")
const fs = require("fs")
const OUT = "/workspace/cmp-proto-mine"
const sleep = ms => new Promise(r => setTimeout(r, ms))
;(async () => {
  fs.mkdirSync(OUT, { recursive: true })
  const br = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: true, protocolTimeout: 300000,
    args: ["--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--user-data-dir=/tmp/chrome-cmp3-" + Date.now()]
  })
  const p = await br.newPage()
  await p.setViewport({ width: 1200, height: 540, isLandscape: true, deviceScaleFactor: 2 })
  const themes = ["felt", "ivory", "midnight"]
  for (const t of themes) {
    for (const [tag, url] of [["proto", "http://127.0.0.1:8199/index.html"], ["mine", "http://127.0.0.1:8190/menu.html"]]) {
      await p.goto(url, { waitUntil: "load", timeout: 60000 })
      await p.evaluate(th => {
        document.documentElement.setAttribute("data-theme", th)
        document.documentElement.setAttribute("data-ui-theme", th)
        document.documentElement.setAttribute("data-home-theme", th)
        try {
          const raw = localStorage.getItem("billiards_cn_settings_v1")
          const s = raw ? JSON.parse(raw) : {}
          s.uiTheme = th
          localStorage.setItem("billiards_cn_settings_v1", JSON.stringify(s))
        } catch (e) {}
      }, t)
      await p.reload({ waitUntil: "load" })
      await sleep(900)
      await p.screenshot({ path: `${OUT}/three-${tag}-${t}.png` })
    }
  }
  await br.close()
  console.log("done")
})().catch(e => { console.error(e); process.exit(1) })
