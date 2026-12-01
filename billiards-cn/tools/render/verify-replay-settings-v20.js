/**
 * v1.10.0 需求5验证：回放还原录制时的场景/球杆/球桌设置，退出恢复观看者设置。
 * 直接用 localStorage 造一个带 settings 的回放 state，避免漫长造局。
 */
const puppeteer = require("puppeteer-core")
const BASE = process.env.BASE || "http://127.0.0.1:8160"
const CHROME = "/usr/bin/chromium"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const errors = []
async function waitFor(page, fn, budget, label) {
  const t0 = Date.now()
  while (Date.now() - t0 < budget) {
    if (await page.evaluate(fn).catch(() => false)) return true
    await sleep(80)
  }
  throw new Error("timeout: " + label)
}
(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: "new", protocolTimeout: 60000,
    args: ["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote",
      "--ozone-platform=headless","--use-gl=angle","--use-angle=swiftshader",
      "--enable-unsafe-swiftshader","--in-process-gpu","--disable-gpu-sandbox",
      "--window-size=393,851","--user-data-dir=/tmp/chrome-r20s"],
    env: { ...process.env, DISPLAY: "" },
  })
  const page = await browser.newPage()
  page.on("pageerror", (e) => { errors.push(String(e)) })
  try {
    // 1) 先打开一次拿到合法的 init/shots 模板（用真实造局的最小数据）
    await page.goto(`${BASE}/play.html?bot=ClawBreak`, { waitUntil: "domcontentloaded", timeout: 120000 })
    await waitFor(page, () => {
      const c = document.querySelector("#viewP1 canvas"); const l = document.getElementById("view3dLoading")
      return !!(c && c.width > 0) && (!l || getComputedStyle(l).display === "none")
    }, 90000, "canvas")
    await waitFor(page, () => {
      const c = window.container
      return !!(c && c.table && c.table.cue && c.table.cue.aimInputs && !c.table.cue.aimInputs.isDisabled())
    }, 150000, "aim ready")
    // 打一杆产生合法 shots（复用主脚本已验证的等待逻辑）
    const ready = await waitFor(page, () => {
      const c = window.container
      const ctrl = c && c.controller
      if (!ctrl) return false
      if (ctrl.name === "PlaceBall") { document.getElementById("cueHit")?.click(); return false }
      return typeof ctrl.playShot === "function"
    }, 45000, "shot ready").catch(() => -1)
    if (ready === -1) throw new Error("no playShot controller")
    await sleep(250)
    await page.evaluate(() => {
      const c = window.container
      c.table.cue.setAimAngle(0.3, c.table); c.table.cue.setPower(0.7)
      c.controller = c.controller.playShot()
    })
    await waitFor(page, () => window.container.controller?.name !== "PlayShot", 60000, "shot done").catch(()=>{})
    await sleep(800)
    const state = await page.evaluate(() => {
      const c = window.container
      const g = c.recorder.wholeGame()
      // 观看者当前设置设为 snow/classic
      const s = JSON.parse(localStorage.getItem("billiards_cn_settings_v1") || "{}")
      s.scene = "snow"; s.skin = "classic"; s.cueTheme = "auto"; s.tableSkin = "classic"
      localStorage.setItem("billiards_cn_settings_v1", JSON.stringify(s))
      // 录像设置设为 tea / emerald / dragon
      g.settings = { scene: "tea", skin: "emerald", cueTheme: "dragon", tableSkin: "classic" }
      return g
    })
    console.log("  state.settings =", JSON.stringify(state.settings))
    // parse() 会先试 JSON.parse，直接注入 JSON 字符串即可
    const payload = JSON.stringify(state)

    // 2) 观看者设置写入 snow，再进入回放
    const id = "probe20s_" + Date.now()
    await page.evaluate((id, payload) => {
      try { sessionStorage.setItem("bcr:" + id, payload) } catch (e) {}
      globalThis.location.href = `play.html?replayId=${encodeURIComponent(id)}&ruletype=nineball`
    }, id, payload).catch(()=>{})
    await waitFor(page, () => window.container?.controller?.name === "Replay", 60000, "replay")
    await sleep(1200)

    const inReplay = await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem("billiards_cn_settings_v1") || "{}")
      return { scene: s.scene, skin: s.skin, cueTheme: s.cueTheme, tableSkin: s.tableSkin }
    })
    console.log("  回放中 Settings:", JSON.stringify(inReplay))
    const ok = inReplay.scene === "tea" && inReplay.skin === "emerald" && inReplay.cueTheme === "dragon"
    console.log(ok ? "  ✓ 回放使用录制时的场景/球杆设置" : "  ✗ 设置未还原")

    // 3) 退出回放（直接调用 leaveReplay 不可访问，用 exit 按钮）
    await page.evaluate(() => document.getElementById("replayExitBtn")?.click())
    await sleep(1500)
    const afterExit = await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem("billiards_cn_settings_v1") || "{}")
      return { href: location.href, scene: s.scene, skin: s.skin, cueTheme: s.cueTheme }
    })
    console.log("  退出后:", JSON.stringify(afterExit))
    // 退出会跳 menu.html，Settings 应恢复观看者 snow/classic/auto
    const restored = afterExit.scene === "snow" && afterExit.skin === "classic" && afterExit.cueTheme === "auto"
    console.log(restored ? "  ✓ 退出后恢复观看者设置" : "  ✗ 退出后设置未恢复")

    if (!ok || !restored) process.exitCode = 1
    if (errors.length) { console.log("  pageerrors:", errors.slice(0,3)); process.exitCode = 1 }
    if (!process.exitCode) console.log("\n===== SETTINGS PASS =====")
  } catch (e) {
    console.error("FAIL:", e.message, errors.slice(0,3))
    process.exitCode = 1
  } finally { await browser.close() }
})()
