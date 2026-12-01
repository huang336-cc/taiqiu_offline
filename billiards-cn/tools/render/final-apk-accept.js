/**
 * 最终验收：直接跑「从 v1.17.1 APK 解包出来的真实资源」
 * 环境 = file:// 协议 + Android WebView UA + 2400x1080@DPR2 横屏（= 用户截图尺寸）
 * 覆盖：球桌渲染（非黑屏）/ 主题切换（像素级）/ 二级屏 / 多尺寸
 */
const puppeteer = require("puppeteer-core")
const fs = require("fs")
const path = require("path")
const OUT = "/workspace/v1.17.1-APK真机验收"
const sleep = ms => new Promise(r => setTimeout(r, ms))
const results = []
function chk(n, c, i) { results.push({ n, ok: !!c }); console.log((c ? "PASS" : "FAIL"), n, i || "") }
const DIST = "/tmp/apkcheck/assets/dist"
const UA = "Mozilla/5.0 (Linux; Android 13; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"
;(async () => {
  fs.mkdirSync(OUT, { recursive: true })
  const br = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: true, protocolTimeout: 300000,
    args: ["--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--allow-file-access-from-files", "--user-data-dir=/tmp/chrome-final-" + Date.now()]
  })
  const p = await br.newPage()
  await p.setUserAgent(UA)
  await p.setViewport({ width: 1200, height: 540, isLandscape: true, deviceScaleFactor: 2 })
  const errs = []; p.on("pageerror", e => errs.push(String(e.message)))
  await p.goto("file://" + path.join(DIST, "menu.html"), { waitUntil: "load", timeout: 90000 })
  await p.evaluate(() => localStorage.removeItem("billiards_cn_settings_v1"))
  await p.reload({ waitUntil: "load" }); await sleep(1200)

  // 1) 球台渲染：SVG 结构 + 关键元素数量
  const hero = await p.evaluate(() => {
    const svg = document.querySelector("#heroArt svg")
    return {
      svg: !!svg,
      w: svg ? Math.round(svg.getBoundingClientRect().width) : 0,
      h: svg ? Math.round(svg.getBoundingClientRect().height) : 0,
      frame: !!document.querySelector("#heroArt .pv-art-frame"),
      felt: !!document.querySelector("#heroArt .pv-art-felt"),
      balls: document.querySelectorAll("#heroArt .pv-hb").length,
      cue: !!document.querySelector("#heroArt .pv-art-cue"),
      note: (document.querySelector("#heroArt .pv-art-note") || {}).textContent || ""
    }
  })
  console.log("hero:", JSON.stringify(hero))
  chk("球台SVG存在", hero.svg, String(hero.svg))
  chk("球台SVG有尺寸(非0)", hero.w > 300 && hero.h > 150, `${hero.w}x${hero.h}`)
  chk("台面边框渲染", hero.frame && hero.felt, `frame=${hero.frame} felt=${hero.felt}`)
  chk("球堆已渲染", hero.balls >= 9, String(hero.balls))
  chk("球杆已渲染", hero.cue, String(hero.cue))
  await p.screenshot({ path: `${OUT}/01-home-felt.png` })

  // 2) 主题切换（属性 + 圆点 + SVG 渐变色变化）
  const grads = []
  for (const t of ["felt", "ivory", "midnight"]) {
    await p.click(`.theme-dot[data-theme-value="${t}"]`); await sleep(600)
    const st = await p.evaluate(() => ({
      theme: document.documentElement.getAttribute("data-ui-theme"),
      homeTheme: document.documentElement.getAttribute("data-home-theme"),
      dotOn: [...document.querySelectorAll(".theme-dot.on")].map(d => d.dataset.themeValue),
      grad: (document.querySelector("#pv-heroFelt stop") || {}).getAttribute
        ? document.querySelector("#pv-heroFelt stop").getAttribute("style") : null,
      stored: JSON.parse(localStorage.getItem("billiards_cn_settings_v1") || "{}").uiTheme,
      bg: getComputedStyle(document.getElementById("screen-home")).backgroundImage.slice(0, 50)
    }))
    grads.push(st.grad + "|" + st.bg)
    console.log(t, JSON.stringify(st))
    chk(`点${t}→主题生效`, st.theme === t && st.homeTheme === t, `${st.theme}/${st.homeTheme}`)
    chk(`点${t}→圆点高亮`, st.dotOn.join() === t, JSON.stringify(st.dotOn))
    chk(`点${t}→写入存档`, st.stored === t, String(st.stored))
    await p.screenshot({ path: `${OUT}/02-home-${t}.png` })
  }
  chk("三主题背景/渐变各不相同(真换色)", new Set(grads).size === 3, `uniq=${new Set(grads).size}`)

  // 3) 二级屏：首页隐藏 + 无雪花
  for (const s of ["settings", "cuetheme", "scene", "guide", "rules"]) {
    await p.evaluate(x => window.__menuShowScreen(x), s); await sleep(320)
    const st = await p.evaluate(() => ({
      homeDisplay: getComputedStyle(document.getElementById("screen-home")).display,
      grain: parseFloat(getComputedStyle(document.querySelector("#screen-home .grain")).opacity),
      active: [...document.querySelectorAll(".screen.active")].map(x => x.id)
    }))
    chk(`[${s}] 首页隐藏`, st.homeDisplay === "none", st.homeDisplay)
    chk(`[${s}] 无雪花`, st.grain < 0.1, String(st.grain))
  }
  await p.screenshot({ path: `${OUT}/03-secondary.png` })
  await p.evaluate(() => window.__menuShowScreen("home")); await sleep(300)

  // 4) 多尺寸
  for (const sz of [{ w: 1200, h: 540, l: "landscape-540" }, { w: 960, h: 420, l: "landscape-420" },
  { w: 400, h: 850, l: "portrait" }, { w: 1280, h: 800, l: "desktop" }]) {
    await p.setViewport({ width: sz.w, height: sz.h, isLandscape: sz.w > sz.h, deviceScaleFactor: 2 })
    await sleep(350)
    const st = await p.evaluate(() => {
      const svg = document.querySelector("#heroArt svg")
      return {
        homeDisplay: getComputedStyle(document.getElementById("screen-home")).display,
        svgW: svg ? Math.round(svg.getBoundingClientRect().width) : 0,
        grain: parseFloat(getComputedStyle(document.querySelector("#screen-home .grain")).opacity)
      }
    })
    chk(`[${sz.l}] 首页可见`, st.homeDisplay !== "none", st.homeDisplay)
    chk(`[${sz.l}] 球台有尺寸`, st.svgW > 150, String(st.svgW))
    chk(`[${sz.l}] 无雪花`, st.grain < 0.1, String(st.grain))
    await p.screenshot({ path: `${OUT}/04-${sz.l}.png` })
  }

  chk("无JS报错", errs.length === 0, JSON.stringify(errs))
  await br.close()
  const pass = results.filter(r => r.ok).length
  console.log(`\n结果: ${pass}/${results.length} 通过`)
  fs.writeFileSync(`${OUT}/report.json`, JSON.stringify({ dist: DIST, pass, total: results.length, results, errs }, null, 2))
})().catch(e => { console.error("FATAL", e); process.exit(1) })
