/**
 * v1.17.1 最终回归：二级屏隐藏 + 无雪花 + 主题圆点 + 多尺寸 + 线上/本地。
 * 用法: node final-v1171.js --base=http://127.0.0.1:8190 [--online]
 */
const puppeteer = require("puppeteer-core")
const fs = require("fs")
const arg = process.argv.find(a => a.startsWith("--base="))
const BASE = arg ? arg.split("=")[1] : "http://127.0.0.1:8190"
const ONLINE = process.argv.includes("--online")
const OUT = ONLINE ? "/workspace/v1.17.1-线上回归" : "/workspace/v1.17.1-本地回归"
const sleep = ms => new Promise(r => setTimeout(r, ms))
const results = []
function chk(n, c, i) { results.push({ n, ok: !!c }); console.log((c ? "PASS" : "FAIL"), n, i || "") }
;(async () => {
  fs.mkdirSync(OUT, { recursive: true })
  const br = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: true, protocolTimeout: 300000,
    args: ["--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--window-size=1200,800", "--user-data-dir=/tmp/chrome-f1171-" + Date.now()]
  })
  const p = await br.newPage()
  const errs = []; p.on("pageerror", e => errs.push(String(e.message)))
  await p.setViewport({ width: 1070, height: 506, isLandscape: true })
  let url = BASE + "/menu.html"
  if (ONLINE) url += "?sharecode=I67DJCFW6E"
  await p.goto(url, { waitUntil: "load", timeout: 90000 })
  await p.evaluate(() => localStorage.removeItem("billiards_cn_settings_v1"))
  await p.reload({ waitUntil: "load" }); await sleep(900)

  const snapState = () => p.evaluate(() => {
    const home = document.getElementById("screen-home")
    const grain = home.querySelector(".grain")
    return {
      active: [...document.querySelectorAll(".screen.active")].map(s => s.id),
      homeDisplay: getComputedStyle(home).display,
      grainOpacity: parseFloat(getComputedStyle(grain).opacity),
      theme: document.documentElement.getAttribute("data-ui-theme"),
      dotOn: [...document.querySelectorAll(".theme-dot.on")].map(d => d.dataset.themeValue),
      title: document.querySelector(".screen.active .screen-title")?.textContent || ""
    }
  })

  // A) 所有二级屏：首页必须隐藏 + 无雪花
  const screens = ["settings", "cuetheme", "scene", "guide", "rules", "replay", "license", "changelog"]
  for (const s of screens) {
    await p.evaluate(x => window.__menuShowScreen(x), s); await sleep(280)
    const st = await snapState()
    chk(`[${s}] 首页隐藏`, st.homeDisplay === "none", st.homeDisplay)
    chk(`[${s}] 无雪花(grain<0.1)`, st.grainOpacity < 0.1, String(st.grainOpacity))
    // replay 是独立浮层（replayListOverlay），不是 .screen，__menuShowScreen 会清空所有 screen，属正常
    if (s === "replay") {
      chk(`[${s}] 无残留screen`, st.active.length === 0, JSON.stringify(st.active))
    } else {
      chk(`[${s}] 仅该屏active`, st.active.length === 1 && st.active[0] === "screen-" + s, JSON.stringify(st.active))
    }
  }
  await p.screenshot({ path: `${OUT}/last-secondary-screen.png` })

  // B) 返回首页：显示 + 圆点
  await p.evaluate(() => window.__menuShowScreen("home")); await sleep(300)
  let st = await snapState()
  chk("返回首页→首页显示", st.homeDisplay !== "none", st.homeDisplay)
  chk("返回首页→grain淡", st.grainOpacity < 0.1, String(st.grainOpacity))

  // C) 三主题圆点视觉切换 + 无雪花
  for (const t of ["felt", "ivory", "midnight"]) {
    await p.click(`.theme-dot[data-theme-value="${t}"]`); await sleep(380)
    st = await snapState()
    chk(`圆点${t}→生效`, st.theme === t, st.theme)
    chk(`圆点${t}→高亮`, st.dotOn.join() === t, JSON.stringify(st.dotOn))
    chk(`圆点${t}→无雪花`, st.grainOpacity < 0.1, String(st.grainOpacity))
  }
  await p.screenshot({ path: `${OUT}/home-midnight.png` })

  // D) 多尺寸：横屏矮屏 / 竖屏 / 桌面
  const sizes = [
    { w: 1070, h: 506, label: "landscape-short" },
    { w: 844, h: 390, label: "landscape-tiny" },
    { w: 390, h: 844, label: "portrait" },
    { w: 1200, h: 800, label: "desktop" }
  ]
  for (const sz of sizes) {
    await p.setViewport({ width: sz.w, height: sz.h, isLandscape: sz.w > sz.h })
    await sleep(320)
    st = await snapState()
    chk(`[${sz.label}] 首页可见`, st.homeDisplay !== "none", st.homeDisplay)
    chk(`[${sz.label}] 无雪花`, st.grainOpacity < 0.1, String(st.grainOpacity))
    await p.evaluate(() => window.__menuShowScreen("settings")); await sleep(280)
    const st2 = await snapState()
    chk(`[${sz.label}] 设置页首页隐藏`, st2.homeDisplay === "none", st2.homeDisplay)
    await p.evaluate(() => window.__menuShowScreen("home")); await sleep(200)
    await p.screenshot({ path: `${OUT}/home-${sz.label}.png` })
  }

  chk("无JS报错", errs.length === 0, JSON.stringify(errs))
  await br.close()
  const pass = results.filter(r => r.ok).length
  console.log(`\n结果: ${pass}/${results.length} 通过`)
  fs.writeFileSync(`${OUT}/report.json`, JSON.stringify({ base: BASE, online: ONLINE, pass, total: results.length, results, errs }, null, 2))
})().catch(e => { console.error("FATAL", e); process.exit(1) })
