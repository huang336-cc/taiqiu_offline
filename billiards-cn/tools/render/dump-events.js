/** dump 回放事件流的 type 序列，确认 AIM 与 SCORE 的真实相对顺序。 */
const puppeteer = require("puppeteer-core")
const BASE = "http://127.0.0.1:8160"
const CHROME = "/usr/bin/chromium"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function waitFor(page, fn, budget, label) {
  const t0 = Date.now()
  while (Date.now() - t0 < budget) {
    if (await page.evaluate(fn).catch(() => false)) return true
    await sleep(80)
  }
  throw new Error("timeout: " + label)
}
;(async () => {
  const b = await puppeteer.launch({
    executablePath: CHROME, headless: "new", protocolTimeout: 60000,
    args: ["--no-sandbox","--hide-scrollbars","--disable-dev-shm-usage","--no-zygote",
      "--ozone-platform=headless","--use-gl=angle","--use-angle=swiftshader",
      "--enable-unsafe-swiftshader","--in-process-gpu","--disable-gpu-sandbox",
      "--window-size=393,851","--user-data-dir=/tmp/chrome-ev-"+Date.now()],
    env: { ...process.env, DISPLAY: "" },
  })
  const p = await b.newPage()
  await p.goto(`${BASE}/play.html?bot=ClawBreak`, { waitUntil: "domcontentloaded", timeout: 120000 })
  await waitFor(p, () => {
    const c = document.querySelector("#viewP1 canvas")
    const l = document.getElementById("view3dLoading")
    return !!(c && c.width > 0) && (!l || getComputedStyle(l).display === "none")
  }, 90000, "canvas")
  await waitFor(p, () => {
    const c = window.container
    return !!(c && c.table && c.table.cue && c.table.cue.aimInputs && !c.table.cue.aimInputs.isDisabled())
  }, 150000, "aim")
  const powers = [0.75, 0.6, 0.7, 0.55, 0.65, 0.72]
  for (let k = 0; k < powers.length; k++) {
    const ready = await waitFor(p, () => {
      const c = window.container; const ctrl = c && c.controller
      if (!ctrl) return false
      if (ctrl.name === "PlaceBall") { document.getElementById("cueHit")?.click(); return false }
      return typeof ctrl.playShot === "function"
    }, 45000, "shot"+k).catch(() => false)
    if (!ready) break
    await sleep(250)
    await p.evaluate((k, pw) => {
      const c = window.container
      c.table.cue.setAimAngle(0.25 + k * 0.2, c.table)
      c.table.cue.setPower(pw)
      c.controller = c.controller.playShot()
    }, k, powers[k])
    await waitFor(p, () => window.container.controller?.name !== "PlayShot", 60000, "done"+k).catch(()=>{})
    await sleep(600)
  }
  const info = await p.evaluate(() => {
    const g = window.container.recorder.wholeGame()
    const events = g.shots || []
    const seq = events.map((e, i) => ({
      i, type: e.type,
      p1: e.p1, p2: e.p2, ow: e.ow,
    }))
    return { count: events.length, seq }
  })
  console.log("事件总数:", info.count)
  console.log("type 枚举参考: AIM=?, SCORE=?, 需对照")
  console.log("序列:")
  info.seq.forEach((e) => console.log(`  [${e.i}] type=${e.type} ${e.p1!==undefined?'p1='+e.p1+' p2='+e.p2:''} ${e.ow!==undefined?'ow='+e.ow:''}`))
  await b.close()
})().catch(e => { console.error("ERR", e.message); process.exit(1) })
