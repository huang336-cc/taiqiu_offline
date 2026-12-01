/** 双向同步：设置页文字按钮 ↔ 首页圆点，切完返回首页看圆点是否跟随 */
const puppeteer = require("puppeteer-core")
const BASE = "http://127.0.0.1:8190"
const sleep = ms => new Promise(r => setTimeout(r, ms))
const results = []
function chk(n, c, i) { results.push(!!c); console.log((c ? "PASS" : "FAIL"), n, i || "") }
;(async () => {
  const br = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: false, protocolTimeout: 300000,
    args: ["--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--window-size=1070,506", "--user-data-dir=/tmp/chrome-sync-" + Date.now()]
  })
  const p = await br.newPage(); await p.setViewport({ width: 1070, height: 506, isLandscape: true })
  await p.goto(BASE + "/menu.html", { waitUntil: "load" })
  await p.evaluate(() => localStorage.removeItem("billiards_cn_settings_v1"))
  await p.reload({ waitUntil: "load" }); await sleep(800)

  // 场景：设置页点"墨绿绒"(felt) → 返回首页 → 圆点应高亮 felt（而不是停在 ivory）
  await p.click("#btnSettings"); await sleep(350)
  await p.click('#uiThemeSeg .seg-btn[data-theme-value="felt"]'); await sleep(400)
  let s = await p.evaluate(() => ({
    theme: document.documentElement.getAttribute("data-ui-theme"),
    segOn: [...document.querySelectorAll("#uiThemeSeg .seg-btn.active")].map(b => b.dataset.themeValue),
    homeDisplay: getComputedStyle(document.getElementById("screen-home")).display
  }))
  chk("设置页点felt→主题=felt", s.theme === "felt", s.theme)
  chk("设置页点felt→文字按钮高亮felt", s.segOn.join() === "felt", JSON.stringify(s.segOn))
  chk("设置页打开时首页隐藏", s.homeDisplay === "none", s.homeDisplay)

  await p.evaluate(() => window.__menuShowScreen("home")); await sleep(350)
  s = await p.evaluate(() => ({
    theme: document.documentElement.getAttribute("data-ui-theme"),
    dotOn: [...document.querySelectorAll(".theme-dot.on")].map(d => d.dataset.themeValue),
    homeDisplay: getComputedStyle(document.getElementById("screen-home")).display
  }))
  chk("返回首页→圆点跟随felt", s.dotOn.join() === "felt", JSON.stringify(s.dotOn))
  chk("返回首页→首页显示", s.homeDisplay !== "none", s.homeDisplay)

  // 反向：首页圆点切 midnight → 进设置页 → 文字按钮高亮 midnight
  await p.click('.theme-dot[data-theme-value="midnight"]'); await sleep(400)
  await p.click("#btnSettings"); await sleep(350)
  s = await p.evaluate(() => ({
    theme: document.documentElement.getAttribute("data-ui-theme"),
    segOn: [...document.querySelectorAll("#uiThemeSeg .seg-btn.active")].map(b => b.dataset.themeValue)
  }))
  chk("圆点切midnight→设置页文字按钮高亮midnight", s.segOn.join() === "midnight", JSON.stringify(s.segOn))

  await br.close()
  console.log(`\n结果: ${results.filter(Boolean).length}/${results.length} 通过`)
})().catch(e => { console.error("FATAL", e); process.exit(1) })
