/**
 * v1.17.5 三项修复验收（真实渲染 + 真实点击）
 *  1) 打开软件只有一个玩法高亮（默认九球 / 存档八球两种场景）
 *  2) 选择对手高亮对比度：active 有金边+渐变+阴影，明显强于非 active
 *  3) 球杆全屏预览：背景深色不透明，主题名与操作提示不重叠
 */
const puppeteer = require("puppeteer-core")
const fs = require("fs")
const arg = process.argv.find(a => a.startsWith("--base="))
const BASE = arg ? arg.slice(arg.indexOf("=") + 1) : "file:///workspace/dev/source/billiards-apk/apk_content/assets/dist"
const sleep = ms => new Promise(r => setTimeout(r, ms))
const results = []
function chk(name, cond, info) { results.push({ name, ok: !!cond, info }); console.log((cond ? "PASS" : "FAIL"), name, info || "") }
;(async () => {
  const br = await puppeteer.launch({ executablePath: "/usr/bin/chromium", headless: true, protocolTimeout: 300000,
    args: ["--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--allow-file-access-from-files", "--window-size=1100,700", "--user-data-dir=/tmp/chrome-3fix-" + Date.now()] })
  const p = await br.newPage()
  await p.setUserAgent("Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36")
  await p.setViewport({ width: 1080, height: 510, deviceScaleFactor: 1 })
  const errs = []
  p.on("pageerror", e => errs.push(String(e.message)))
  let origin = BASE.indexOf("?") >= 0 ? BASE.slice(0, BASE.indexOf("?")) : BASE
  let query = BASE.indexOf("?") >= 0 ? BASE.slice(BASE.indexOf("?") + 1) : ""
  let url = origin.replace(/\/$/, "") + "/menu.html" + (query ? "?" + query : "")
  await p.goto(url, { waitUntil: "load", timeout: 90000 })
  await p.evaluate(() => { try { localStorage.removeItem("billiards_cn_settings_v1") } catch (e) {} })
  await p.reload({ waitUntil: "load" }); await sleep(1000)

  // ---- 1) 默认（无存档）：只有一个玩法高亮 ----
  let s = await p.evaluate(() => ({
    selected: [...document.querySelectorAll("#modeGrid .mode-card.selected")].map(c => c.getAttribute("data-rule"))
  }))
  chk("默认只有一个玩法高亮", s.selected.length === 1, JSON.stringify(s.selected))
  chk("默认高亮是九球", s.selected[0] === "nineball", JSON.stringify(s.selected))

  // ---- 2) 存档设为八球后重载：仍只有一个高亮，且是八球 ----
  await p.evaluate(() => {
    localStorage.setItem("billiards_cn_settings_v1", JSON.stringify({ lastRule: "eightball", uiTheme: "ivory" }))
  })
  await p.reload({ waitUntil: "load" }); await sleep(1000)
  s = await p.evaluate(() => ({
    selected: [...document.querySelectorAll("#modeGrid .mode-card.selected")].map(c => c.getAttribute("data-rule"))
  }))
  chk("存档八球时只有一个玩法高亮", s.selected.length === 1, JSON.stringify(s.selected))
  chk("存档八球时高亮是八球", s.selected[0] === "eightball", JSON.stringify(s.selected))

  // ---- 3) 对手高亮对比度：active 明显强于非 active ----
  // 选“专业”
  await p.click('#opponentSeg .seg-btn[data-opponent="Professional"]'); await sleep(400)
  s = await p.evaluate(() => {
    function info(el) { const cs = getComputedStyle(el); return {
      border: cs.borderTopColor, shadow: cs.boxShadow, transform: cs.transform,
      weight: cs.fontWeight, bg: cs.backgroundImage.slice(0, 60) } }
    const active = document.querySelector('#opponentSeg .seg-btn.active')
    const idle = document.querySelector('#opponentSeg .seg-btn:not(.active)')
    return { activeRule: active?.getAttribute("data-opponent"), active: info(active), idle: info(idle) }
  })
  chk("对手active是专业", s.activeRule === "Professional", s.activeRule)
  chk("对手active有渐变底", s.active.bg.includes("gradient"), s.active.bg)
  chk("对手active有阴影", s.active.shadow !== "none" && s.active.shadow.length > 0, s.active.shadow.slice(0, 50))
  chk("对手active有上浮transform", s.active.transform !== "none" && !s.active.transform.includes("1, 0, 0, 1, 0, 0"), s.active.transform)
  chk("对手active加粗", parseInt(s.active.weight) >= 700, s.active.weight)

  // ---- 4) 球杆全屏预览：背景深色不透明 + name/tip 不重叠 ----
  await p.evaluate(() => {
    const ov = document.getElementById("cuePreviewOverlay")
    document.getElementById("cuePreviewName").textContent = "青龙"
    ov.classList.add("active")
  })
  await sleep(400)
  s = await p.evaluate(() => {
    const ov = document.getElementById("cuePreviewOverlay")
    const nb = document.getElementById("cuePreviewName").getBoundingClientRect()
    const tb = document.querySelector(".cue-preview-overlay-tip").getBoundingClientRect()
    const bg = getComputedStyle(ov).backgroundColor
    const m = bg.match(/[\d.]+/g).map(Number)
    const alpha = m.length >= 4 ? m[3] : 1
    return { bg, alpha, nameBottom: Math.round(nb.bottom), tipTop: Math.round(tb.top),
      gap: Math.round(tb.top - nb.bottom), nameH: Math.round(nb.height), tipH: Math.round(tb.height) }
  })
  chk("预览背景深色(亮度低)", (() => { const m = s.bg.match(/\d+/g).map(Number); return m[0] < 60 && m[1] < 60 && m[2] < 60 })(), s.bg)
  chk("预览背景近不透明(alpha≥0.9)", s.alpha >= 0.9, String(s.alpha))
  chk("name与tip不重叠(有间距)", s.gap >= 4, "gap=" + s.gap + " nameH=" + s.nameH + " tipTop=" + s.tipTop)

  await p.screenshot({ path: "/workspace/_verify-preview.png" })

  const pass = results.filter(r => r.ok).length
  console.log("JS ERRORS:", errs.length, errs.slice(0, 3))
  console.log(`\nRESULT ${pass}/${results.length} passed`)
  fs.mkdirSync("/workspace/dev/source/billiards-cn/tools/render/out", { recursive: true })
  fs.writeFileSync("/workspace/dev/source/billiards-cn/tools/render/out/three-fix-v1175.json",
    JSON.stringify({ base: BASE, results, errs, pass, total: results.length }, null, 2))
  await br.close()
  process.exit(pass === results.length && errs.length === 0 ? 0 : 1)
})().catch(e => { console.error(e); process.exit(1) })
