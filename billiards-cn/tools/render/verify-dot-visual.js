/**
 * 视觉级验证主题圆点：点击后首页背景色/圆点高亮/存档是否一致切换。
 * 覆盖 felt/ivory/midnight 三色，横屏尺寸（用户报告尺寸）。
 */
const puppeteer = require("puppeteer-core")
const fs = require("fs")
const BASE = "http://127.0.0.1:8190"
const OUT = "/workspace/verify-dot-visual"
const sleep = ms => new Promise(r => setTimeout(r, ms))
const results = []
function chk(n, c, i) { results.push({ n, ok: !!c }); console.log((c ? "PASS" : "FAIL"), n, i || "") }
;(async () => {
  fs.mkdirSync(OUT, { recursive: true })
  const br = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: false, protocolTimeout: 300000,
    args: ["--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--window-size=1070,506", "--user-data-dir=/tmp/chrome-dotv-" + Date.now()]
  })
  const p = await br.newPage(); await p.setViewport({ width: 1070, height: 506, isLandscape: true })
  const errs = []; p.on("pageerror", e => errs.push(String(e.message)))
  await p.goto(BASE + "/menu.html", { waitUntil: "load", timeout: 90000 })
  await p.evaluate(() => localStorage.removeItem("billiards_cn_settings_v1"))
  await p.reload({ waitUntil: "load" }); await sleep(800)

  const sample = () => p.evaluate(() => {
    const home = document.getElementById("screen-home")
    const hbg = getComputedStyle(home).backgroundColor
    const bgImg = getComputedStyle(home).backgroundImage
    const grain = getComputedStyle(home.querySelector(".grain")).opacity
    const on = [...document.querySelectorAll(".theme-dot.on")].map(d => d.dataset.themeValue)
    const ink = getComputedStyle(document.documentElement).getPropertyValue("--ink").trim()
    return {
      theme: document.documentElement.getAttribute("data-ui-theme"),
      homeTheme: document.documentElement.getAttribute("data-home-theme"),
      hbg, bgHasGradient: bgImg !== "none", grain, dotOn: on, ink,
      stored: JSON.parse(localStorage.getItem("billiards_cn_settings_v1") || "{}").uiTheme,
      homeDisplay: getComputedStyle(home).display
    }
  })

  for (const t of ["felt", "ivory", "midnight"]) {
    // 每次都确保在首页
    await p.evaluate(() => window.__menuShowScreen("home")); await sleep(250)
    await p.click(`.theme-dot[data-theme-value="${t}"]`); await sleep(450)
    const s = await sample()
    console.log(t, JSON.stringify(s))
    chk(`点${t}圆点→data-ui-theme=${t}`, s.theme === t, s.theme)
    chk(`点${t}圆点→data-home-theme=${t}`, s.homeTheme === t, s.homeTheme)
    chk(`点${t}圆点→圆点高亮=${t}`, s.dotOn.join() === t, JSON.stringify(s.dotOn))
    chk(`点${t}圆点→存档=${t}`, s.stored === t, s.stored)
    chk(`点${t}圆点→首页可见`, s.homeDisplay !== "none", s.homeDisplay)
    chk(`点${t}圆点→无雪花(grain<0.1)`, parseFloat(s.grain) < 0.1, s.grain)
    await p.screenshot({ path: `${OUT}/dot-${t}.png` })
  }

  // 刷新后主题持久化
  await p.reload({ waitUntil: "load" }); await sleep(700)
  const s2 = await sample()
  chk("刷新后主题保持midnight", s2.theme === "midnight", s2.theme)
  chk("刷新后圆点高亮midnight", s2.dotOn.join() === "midnight", JSON.stringify(s2.dotOn))
  console.log("JS错误", JSON.stringify(errs))
  chk("无JS报错", errs.length === 0, JSON.stringify(errs))
  await br.close()
  const pass = results.filter(r => r.ok).length
  console.log(`\n结果: ${pass}/${results.length} 通过`)
})().catch(e => { console.error("FATAL", e); process.exit(1) })
