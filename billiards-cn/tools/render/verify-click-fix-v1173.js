/**
 * v1.17.3 针对性回归：球台外观点击 / 规则点开空白
 * 真实点击（非直接 evaluate 切屏），验证：
 *  1) 首页两张球台外观卡（data-target=scene / cuetheme）点击后进入对应二级屏
 *  2) 首页「玩法规则」按钮点开后 #rulesBody 有内容（不再空白）
 *  3) 模式卡「规则」小按钮点开后标题/正文随玩法变化
 *  4) 返回后再次点开仍正常，JS 报错为 0
 * 用法：node verify-click-fix-v1173.js --base=file:///... 或 --base=http://...
 */
const puppeteer = require("puppeteer-core")
const fs = require("fs")
const arg = process.argv.find(a => a.startsWith("--base="))
const BASE = arg ? arg.slice(arg.indexOf("=") + 1) : "http://127.0.0.1:8190"
const sleep = ms => new Promise(r => setTimeout(r, ms))
const results = []
function chk(name, cond, info) {
  results.push({ name, ok: !!cond, info })
  console.log((cond ? "PASS" : "FAIL"), name, info || "")
}
;(async () => {
  const br = await puppeteer.launch({
    executablePath: "/usr/bin/chromium", headless: true, protocolTimeout: 300000,
    args: ["--no-sandbox", "--hide-scrollbars", "--disable-dev-shm-usage", "--no-zygote",
      "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
      "--allow-file-access-from-files", "--window-size=1000,700",
      "--user-data-dir=/tmp/chrome-clickfix-" + Date.now()]
  })
  const p = await br.newPage()
  // APK 真机环境：Android UA + DPR2
  await p.setUserAgent("Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36")
  await p.setViewport({ width: 480, height: 900, deviceScaleFactor: 2 })
  const errs = []
  p.on("pageerror", e => errs.push(String(e.message)))
  p.on("console", m => { if (m.type() === "error") errs.push("console: " + m.text()) })

  // 正确拼接 /menu.html：BASE 可能已带 ?sharecode=...，要把路径插在 ? 之前
  let baseClean = BASE.replace(/\/$/, "")
  let qIdx = baseClean.indexOf("?")
  let origin = qIdx >= 0 ? baseClean.slice(0, qIdx) : baseClean
  let query = qIdx >= 0 ? baseClean.slice(qIdx + 1) : ""
  let url = origin.replace(/\/$/, "") + "/menu.html" + (query ? "?" + query : "")
  await p.goto(url, { waitUntil: "load", timeout: 90000 })
  await p.evaluate(() => { try { localStorage.removeItem("billiards_cn_settings_v1") } catch (e) {} })
  await p.reload({ waitUntil: "load" })
  await sleep(1000)
  console.log("BASE:", BASE, "URL:", url)

  // ---- 1) 首页可见、球台外观卡存在 ----
  let s = await p.evaluate(() => ({
    homeActive: document.querySelector("#screen-home")?.classList.contains("active"),
    skins: [...document.querySelectorAll("#customRows [data-target]")].map(e => e.getAttribute("data-target")),
    cardsCount: document.querySelectorAll("#customRows [data-target]").length
  }))
  chk("首页处于 active", s.homeActive, String(s.homeActive))
  chk("球台外观卡可定位到2个", s.cardsCount === 2, JSON.stringify(s.skins))

  // ---- 1b) 横屏几何：外观卡必须是横排宽卡（宽度≥150，flex-direction=row），
  //        防止再次出现被压成窄方块的回归 ----
  await p.setViewport({ width: 1080, height: 510, deviceScaleFactor: 1 })
  await sleep(400)
  let geo = await p.evaluate(() => {
    const cards = [...document.querySelectorAll("#customRows .skin-card")]
    return cards.map(c => { const r = c.getBoundingClientRect(); const cs = getComputedStyle(c)
      return { w: Math.round(r.width), h: Math.round(r.height), dir: cs.flexDirection } })
  })
  chk("横屏外观卡为横排(2张)", geo.length === 2 && geo.every(g => g.dir === "row"), JSON.stringify(geo))
  chk("横屏外观卡宽度≥150px(非窄方块)", geo.every(g => g.w >= 150), JSON.stringify(geo.map(g => g.w)))
  // 切回竖屏继续点击测试（按钮在竖屏也可点）
  await p.setViewport({ width: 480, height: 900, deviceScaleFactor: 2 })
  await sleep(400)

  // ---- 2) 真实点击「环境场景」卡 → scene 屏 ----
  await p.click('#customRows [data-target="scene"]')
  await sleep(400)
  s = await p.evaluate(() => ({
    active: document.querySelector(".screen.active")?.id,
    sceneCards: document.querySelectorAll("#sceneCards .skin-card").length
  }))
  chk("点环境场景卡→screen-scene", s.active === "screen-scene", s.active)
  chk("scene屏有场景卡", s.sceneCards > 0, String(s.sceneCards))
  // 返回
  await p.evaluate(() => window.__menuShowScreen("home")); await sleep(300)

  // ---- 3) 真实点击「球杆主题」卡 → cuetheme 屏 ----
  await p.click('#customRows [data-target="cuetheme"]')
  await sleep(400)
  s = await p.evaluate(() => ({
    active: document.querySelector(".screen.active")?.id,
    cueCards: document.querySelectorAll("#cueThemeCards .skin-card").length
  }))
  chk("点球杆主题卡→screen-cuetheme", s.active === "screen-cuetheme", s.active)
  chk("cuetheme屏有球杆卡", s.cueCards > 0, String(s.cueCards))
  await p.evaluate(() => window.__menuShowScreen("home")); await sleep(300)

  // ---- 4) 点 dock「外观」按钮 → scene 屏（回归，确保没坏） ----
  await p.evaluate(() => document.getElementById("btnSceneQuick").click()); await sleep(350)
  s = await p.evaluate(() => document.querySelector(".screen.active")?.id)
  chk("dock外观按钮→screen-scene", s === "screen-scene", s)
  await p.evaluate(() => window.__menuShowScreen("home")); await sleep(300)

  // ---- 5) 首页「玩法规则」按钮 → rules 屏且正文非空 ----
  await p.click("#btnRules"); await sleep(400)
  s = await p.evaluate(() => ({
    active: document.querySelector(".screen.active")?.id,
    title: (document.getElementById("rulesTitle")?.textContent || "").trim(),
    bodyLen: (document.getElementById("rulesBody")?.innerHTML || "").trim().length,
    bodyText: (document.getElementById("rulesBody")?.textContent || "").trim().slice(0, 30)
  }))
  chk("玩法规则按钮→screen-rules", s.active === "screen-rules", s.active)
  chk("规则标题非空", s.title.length > 0, s.title)
  chk("规则正文非空(不再空白)", s.bodyLen > 50, "len=" + s.bodyLen + " text=" + s.bodyText)
  await p.evaluate(() => window.__menuShowScreen("home")); await sleep(300)

  // ---- 6) 模式卡「规则」按钮 → 标题随玩法变化 ----
  await p.click('.mode-card[data-rule="snooker"] .mode-rule'); await sleep(400)
  s = await p.evaluate(() => ({
    active: document.querySelector(".screen.active")?.id,
    title: (document.getElementById("rulesTitle")?.textContent || "").trim(),
    bodyLen: (document.getElementById("rulesBody")?.innerHTML || "").trim().length
  }))
  chk("斯诺克规则按钮→screen-rules", s.active === "screen-rules", s.active)
  chk("斯诺克规则标题正确", /斯诺克/.test(s.title), s.title)
  chk("斯诺克规则正文非空", s.bodyLen > 50, "len=" + s.bodyLen)
  await p.evaluate(() => window.__menuShowScreen("home")); await sleep(300)

  // ---- 7) 二次进入仍正常（无残留空白） ----
  await p.click("#btnRules"); await sleep(350)
  s = await p.evaluate(() => ({ bodyLen: (document.getElementById("rulesBody")?.innerHTML || "").trim().length }))
  chk("二次点规则正文仍非空", s.bodyLen > 50, "len=" + s.bodyLen)

  const pass = results.filter(r => r.ok).length
  console.log("JS ERRORS:", errs.length, errs.slice(0, 5))
  console.log(`\nRESULT ${pass}/${results.length} passed`)
  const outDir = "/workspace/dev/source/billiards-cn/tools/render/out"
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(outDir + "/click-fix-v1173-" + (BASE.includes("file:") ? "file" : "http") + ".json",
    JSON.stringify({ base: BASE, results, errs, pass, total: results.length }, null, 2))
  await br.close()
  process.exit(pass === results.length && errs.length === 0 ? 0 : 1)
})().catch(e => { console.error(e); process.exit(1) })
