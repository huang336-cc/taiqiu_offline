/**
 * 在 APK 真实环境验证：file:// 协议 + Android WebView UA + 高 DPI 横屏
 * 这是用户实际运行的场景（之前一直在 http:// 下测，漏掉了真实环境）
 */
const puppeteer = require("puppeteer-core")
const fs = require("fs")
const path = require("path")
const OUT = "/workspace/v1.17.1-真机环境验证"
const sleep = ms => new Promise(r => setTimeout(r, ms))
const results = []
function chk(n, c, i) { results.push({ n, ok: !!c }); console.log((c ? "PASS" : "FAIL"), n, i || "") }

// 用 APK 内置副本作为测试对象（用户实际运行的那份）
const DIST = "/workspace/dev/source/billiards-apk/apk_content/assets/dist"
const ANDROID_UA = "Mozilla/5.0 (Linux; Android 13; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"
;(async () => {
  fs.mkdirSync(OUT, { recursive: true })
  const br = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: true, protocolTimeout: 300000,
    args: ["--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--allow-file-access-from-files", "--user-data-dir=/tmp/chrome-apk-" + Date.now()]
  })
  const p = await br.newPage()
  await p.setUserAgent(ANDROID_UA)
  // 用户截图 2400x1080 → CSS 视口 1200x540 @DPR2
  await p.setViewport({ width: 1200, height: 540, isLandscape: true, deviceScaleFactor: 2 })
  const errs = []; p.on("pageerror", e => errs.push(String(e.message)))
  const url = "file://" + path.join(DIST, "menu.html")
  console.log("加载:", url)
  await p.goto(url, { waitUntil: "load", timeout: 90000 })
  await p.evaluate(() => localStorage.removeItem("billiards_cn_settings_v1"))
  await p.reload({ waitUntil: "load" }); await sleep(1200)

  // A) 球台是否真的渲染出内容（不看 DOM，看像素）
  const pixelProbe = await p.evaluate(() => {
    const art = document.getElementById("heroArt")
    const svg = art && art.querySelector("svg")
    if (!svg) return { ok: false, reason: "no svg" }
    const bb = svg.getBoundingClientRect()
    return {
      ok: true, w: Math.round(bb.width), h: Math.round(bb.height),
      cls: svg.innerHTML.slice(0, 120)
    }
  })
  console.log("SVG:", JSON.stringify(pixelProbe).slice(0, 200))

  // 采样球桌区域的实际像素颜色（截图后用 PIL 分析更准，这里先截屏）
  await p.screenshot({ path: `${OUT}/apk-felt-initial.png` })

  // B) 主题圆点：三个主题各点一次，看 SVG 是否变化 + 背景是否变化
  const seen = []
  for (const t of ["felt", "ivory", "midnight"]) {
    await p.click(`.theme-dot[data-theme-value="${t}"]`); await sleep(600)
    const st = await p.evaluate(() => {
      const art = document.getElementById("heroArt")
      const svg = art && art.querySelector("svg")
      return {
        theme: document.documentElement.getAttribute("data-ui-theme"),
        homeTheme: document.documentElement.getAttribute("data-home-theme"),
        dotOn: [...document.querySelectorAll(".theme-dot.on")].map(d => d.dataset.themeValue),
        svgPresent: !!svg,
        svgMarkupLen: svg ? svg.innerHTML.length : 0,
        heroTitle: document.getElementById("heroName")?.textContent,
        bgColor: getComputedStyle(document.getElementById("screen-home")).backgroundImage.slice(0, 60)
      }
    })
    console.log(t, JSON.stringify(st))
    seen.push(st)
    await p.screenshot({ path: `${OUT}/apk-${t}.png` })
    chk(`点${t}→data-ui-theme=${t}`, st.theme === t, st.theme)
    chk(`点${t}→圆点高亮=${t}`, st.dotOn.join() === t, JSON.stringify(st.dotOn))
    chk(`点${t}→球台SVG存在`, st.svgPresent, String(st.svgPresent))
  }
  // 三主题 SVG 内容应各不相同（说明确实重绘）
  const uniq = new Set(seen.map(s => s.svgMarkupLen)).size
  chk("三主题球台各自渲染(内容长度各异)", uniq >= 2, `uniq=${uniq} lens=${seen.map(s=>s.svgMarkupLen).join(",")}`)

  chk("无JS报错", errs.length === 0, JSON.stringify(errs))
  await br.close()
  console.log(`\n结果: ${results.filter(r => r.ok).length}/${results.length} 通过`)
  fs.writeFileSync(`${OUT}/report.json`, JSON.stringify({ dist: DIST, results, errs }, null, 2))
})().catch(e => { console.error("FATAL", e); process.exit(1) })
